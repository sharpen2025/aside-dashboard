#!/usr/bin/env node
// Aside 업무 대시보드 - 수집기 + 업무지시 도우미
// 이 컴퓨터의 Aside 기록(state.db)을 읽기 전용으로 열어, 루틴 상태/실행 중 작업/작업 기록을
// 비공개 데이터 저장소(GitHub)에 올리고, 대시보드에서 보낸 업무지시를 꺼내 줍니다.
//
// 사용법
//   node dash.mjs collect            상태와 기록을 모아 올림 (1분마다 돌려도 됨)
//   node dash.mjs collect --dry DIR  올리지 않고 DIR 폴더에 파일로만 저장 (점검용)
//   node dash.mjs due                지금 처리할 업무지시 목록 (없으면 NO_COMMANDS)
//   node dash.mjs claim ID           업무지시를 '진행 중'으로 표시 (다른 기기와 겹치지 않게)
//   node dash.mjs finish ID ok|fail FILE   결과(FILE 내용, - 이면 표준입력)를 적고 완료 표시
//   node dash.mjs check              설정과 토큰, 저장소 연결 확인
//
// 설정: 같은 폴더의 config.json, 토큰: config.tokenFile (기본: 같은 폴더의 token, 권한 600)

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const VERSION = '1.0.2';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.ADASH_CONFIG || path.join(HERE, 'config.json');
const STATE_PATH = path.join(HERE, 'state.json');

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJson(p, obj) {
  fs.writeFileSync(p + '.tmp', JSON.stringify(obj, null, 1));
  fs.renameSync(p + '.tmp', p);
}

const cfg = Object.assign({
  machine: 'mini',
  label: '맥미니',
  owner: 'sharpen2025',
  repo: 'aside-dashboard-data',
  branch: 'main',
  asideRoot: '',
  tokenFile: path.join(HERE, 'token'),
  heartbeatMinutes: 10,
  logRebuildDays: 3,
  commandRoutineKeyword: '업무지시함',
}, readJson(CONFIG_PATH, {}));

function findAsideRoot() {
  if (cfg.asideRoot && fs.existsSync(path.join(cfg.asideRoot, 'state.db'))) return cfg.asideRoot;
  const base = path.join(os.homedir(), '.aside', 'u');
  let best = null;
  try {
    for (const d of fs.readdirSync(base)) {
      const p = path.join(base, d, 'state.db');
      if (fs.existsSync(p)) {
        const m = fs.statSync(p).mtimeMs;
        if (!best || m > best.m) best = { root: path.join(base, d), m };
      }
    }
  } catch {}
  if (!best) throw new Error('Aside 기록(state.db)을 찾지 못했습니다. config.json의 asideRoot를 적어 주세요.');
  return best.root;
}

function token() {
  if (process.env.ADASH_TOKEN) return process.env.ADASH_TOKEN.trim();
  try { return fs.readFileSync(cfg.tokenFile, 'utf8').trim(); } catch { return ''; }
}

// ---------- 시간 ----------
const KST = 9 * 3600e3;
const kstDate = (ms) => new Date(ms + KST).toISOString().slice(0, 10);
const toMs = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const n = Number(v);
  if (!Number.isNaN(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(v);
  return Number.isNaN(d) ? null : d;
};

// ---------- 글 정리 ----------
function cleanText(s, max) {
  if (!s) return '';
  let t = String(s)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .replace(/<\/?citation[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[-*]\s+/gm, '· ')
    .replace(/^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/gm, '')
    .replace(/^\s*\|(.*)\|?\s*$/gm, (m, row) => row.split('|').map((c) => c.trim()).filter(Boolean).join(' / '))
    .replace(/\|/g, ' / ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (max && t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

function lastAssistantText(raw) {
  if (!raw) return '';
  let arr;
  try { arr = JSON.parse(raw); } catch { return String(raw); }
  if (!Array.isArray(arr)) arr = [arr];
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    if (!m || m.role !== 'assistant') continue;
    const c = m.content;
    if (typeof c === 'string' && c.trim()) return c;
    if (Array.isArray(c)) {
      const t = c.filter((x) => x && x.type === 'text').map((x) => x.text).join('\n').trim();
      if (t) return t;
    }
  }
  return '';
}

function userRequestText(raw) {
  if (!raw) return '';
  let arr;
  try { arr = JSON.parse(raw); } catch { return ''; }
  if (!Array.isArray(arr)) arr = [arr];
  const parts = [];
  for (const m of arr) {
    if (!m || m.role !== 'user') continue;
    const c = m.content;
    if (typeof c === 'string') parts.push(c);
    else if (Array.isArray(c)) parts.push(c.filter((x) => x && x.type === 'text').map((x) => x.text).join('\n'));
  }
  return parts.join('\n').replace(/<system_message>[\s\S]*?<\/system_message>/g, '').trim();
}

function parseJson(s, fb = null) { try { return s ? JSON.parse(s) : fb; } catch { return fb; } }

function triggerKind(trig) {
  const t = parseJson(trig, {}) || {};
  if (t.type === 'routine') return 'routine';
  if (t.type === 'subagent') return 'subagent';
  if (t.type === 'channel') return 'telegram';
  return 'chat';
}

// ---------- 세션 기록 파일(현재 단계 읽기) ----------
const TOOL_KO = { repl: "브라우저·스크립트 작업", Bash: "명령 실행", bash_interact: "명령 실행", read_file: "파일 읽기", write_file: "파일 쓰기", edit_file: "파일 고치기", WebSearch: "웹 검색", WebFetch: "웹 페이지 읽기", subagent: "하위 작업에 맡김", subagent_wait: "하위 작업 기다림", ask_user_question: "질문하고 기다림", memory_search: "기억 찾기", history_search: "방문 기록 찾기", write_todos: "할 일 정리", routine_update: "자동 작업 설정", message_agent: "다른 작업에 연락", notification: "알림 보내기", search_tools: "도구 찾기", get_time: "시간 확인" };
let sessionDirMap = null;
function sessionDir(root, id) {
  if (!sessionDirMap) {
    sessionDirMap = new Map();
    try {
      for (const d of fs.readdirSync(path.join(root, 'sessions'))) {
        const i = d.lastIndexOf('_');
        if (i > 0) sessionDirMap.set(d.slice(i + 1), path.join(root, 'sessions', d));
      }
    } catch {}
  }
  return sessionDirMap.get(id) || null;
}

function currentStep(root, id) {
  const dir = sessionDir(root, id);
  if (!dir) return null;
  const f = path.join(dir, 'messages.jsonl');
  let fd;
  try {
    const st = fs.statSync(f);
    const len = Math.min(st.size, 256 * 1024);
    fd = fs.openSync(f, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    const lines = buf.toString('utf8').split('\n').filter(Boolean);
    let pendingTool = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      let m; try { m = JSON.parse(lines[i]); } catch { continue; }
      if (m.role === 'toolResult') { if (i === lines.length - 1) pendingTool = false; continue; }
      if (m.role === 'assistant' && Array.isArray(m.content)) {
        const calls = m.content.filter((c) => c && c.type === 'toolCall');
        const texts = m.content.filter((c) => c && c.type === 'text').map((c) => c.text).join(' ').trim();
        const isLast = i === lines.length - 1;
        if (calls.length) {
          const titles = [...new Set(calls.map((c) => (c.arguments && (c.arguments.title || c.arguments.description)) || TOOL_KO[c.name] || c.name).filter(Boolean))];
          return { text: cleanText(titles.join(', '), 120), at: m.timestamp || st.mtimeMs, tool: calls[0].name, inProgress: isLast || pendingTool };
        }
        if (texts) return { text: cleanText(texts, 120), at: m.timestamp || st.mtimeMs, tool: null, inProgress: false };
      }
      if (m.role === 'user') return { text: '요청 확인 중', at: m.timestamp || st.mtimeMs, tool: null, inProgress: true };
    }
    return { text: '', at: st.mtimeMs };
  } catch { return null; } finally { if (fd) try { fs.closeSync(fd); } catch {} }
}

function suspensionInfo(raw) {
  const s = parseJson(raw, null);
  if (!s) return null;
  if (s.kind === 'ask-user-question') {
    const qs = (s.request && s.request.questions) || [];
    return { kind: 'question', text: cleanText(qs.map((q) => q.question).join(' / '), 300), since: toMs(s.createdAt) };
  }
  if (s.kind === 'approval') {
    const sc = (s.request && s.request.scope) || {};
    const what = sc.path ? `${sc.path} (${sc.mode || ''})` : (sc.type || '');
    return { kind: 'approval', text: cleanText('권한 승인 대기: ' + what, 300), since: toMs(s.createdAt) };
  }
  return { kind: s.kind || 'wait', text: '확인 대기', since: toMs(s.createdAt) };
}

// ---------- 수집 ----------
function collect() {
  const root = findAsideRoot();
  const db = new DatabaseSync(path.join(root, 'state.db'), { readOnly: true });
  const q = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch (e) { return []; } };
  const now = Date.now();

  const sessions = q(`select id,title,trigger,routine_id,parent_id,status,suspension,created_at,updated_at from sessions`);
  const sById = new Map(sessions.map((s) => [s.id, s]));
  const lastTurnStmt = (() => { try { return db.prepare(`select id,started_at,finished_at,aborted_at,abort_reason,final_assistant_message,token_usage from session_turns where session_id=? order by id desc limit 1`); } catch { return null; } })();
  const lastTurn = (sid) => { try { return lastTurnStmt ? lastTurnStmt.get(sid) : null; } catch { return null; } };

  const runStatus = (s, t) => {
    if (!s) return 'unknown';
    if (s.status === 'running') return 'running';
    if (s.status === 'suspended') return 'waiting';
    if (s.status === 'errored') return 'error';
    if (t && t.aborted_at) return 'aborted';
    return 'ok';
  };

  // 루틴
  const rows = q(`select id,name,rrule,status,next_run_at,paused_at,created_at,updated_at,session_config,type,deleted_at from routines`);
  const runsByRoutine = new Map();
  for (const s of sessions) {
    if (!s.routine_id) continue;
    if (!runsByRoutine.has(s.routine_id)) runsByRoutine.set(s.routine_id, []);
    runsByRoutine.get(s.routine_id).push(s);
  }
  const routines = [];
  for (const r of rows) {
    if (r.deleted_at || r.status === 'deleted') continue;
    const runs = (runsByRoutine.get(r.id) || []).sort((a, b) => b.created_at - a.created_at);
    const sc = parseJson(r.session_config, {}) || {};
    let last = null;
    if (runs[0]) {
      const s = runs[0];
      const t = lastTurn(s.id);
      last = {
        sid: s.id,
        st: runStatus(s, t),
        start: toMs(t ? t.started_at : s.created_at),
        end: toMs(t && (t.finished_at || t.aborted_at)),
        sum: cleanText(lastAssistantText(t && t.final_assistant_message), 500),
      };
    }
    const day = 86400e3;
    routines.push({
      id: r.id,
      name: r.name,
      status: r.status,
      rrule: r.rrule,
      next: toMs(r.next_run_at),
      perm: sc.permissionMode || null,
      model: sc.model ? `${sc.model.modelId || ''}${sc.model.thinkingLevel ? '/' + sc.model.thinkingLevel : ''}` : null,
      created: toMs(r.created_at),
      last,
      runs24: runs.filter((s) => toMs(s.created_at) > now - day).length,
      err7: runs.filter((s) => toMs(s.created_at) > now - 7 * day && s.status === 'errored').length,
      runs7: runs.filter((s) => toMs(s.created_at) > now - 7 * day).length,
    });
  }

  // 지금 실행 중 / 대기 중
  const active = [];
  for (const s of sessions) {
    if (s.status !== 'running' && s.status !== 'suspended') continue;
    const kind = triggerKind(s.trigger);
    const t = lastTurn(s.id);
    const step = currentStep(root, s.id);
    // 오래 멈춰 있는 '실행 중'은 실제로 끝난 경우가 많아 표시만 구분
    const lastAt = Math.max(toMs(s.updated_at) || 0, (step && step.at) || 0);
    const parent = s.parent_id ? sById.get(s.parent_id) : null;
    active.push({
      sid: s.id,
      title: s.title,
      kind,
      rid: s.routine_id || null,
      st: s.status === 'suspended' ? 'waiting' : 'running',
      start: toMs(t ? t.started_at : s.created_at),
      lastAt,
      stale: s.status === 'running' && now - lastAt > 30 * 60e3,
      step: step ? step.text : '',
      wait: s.status === 'suspended' ? suspensionInfo(s.suspension) : null,
      parent: parent && kind === 'subagent' ? parent.title : null,
    });
  }
  active.sort((a, b) => (a.st === b.st ? (b.start || 0) - (a.start || 0) : a.st === 'running' ? -1 : 1));

  const status = {
    machine: cfg.machine,
    label: cfg.label,
    host: os.hostname(),
    version: VERSION,
    generatedAt: now,
    routines,
    active,
  };

  // 작업 기록 (끝난 대화 차례 단위)
  const st = readJson(STATE_PATH, {});
  const backfill = !st.backfilled;
  const since = backfill ? 0 : now - cfg.logRebuildDays * 86400e3;
  const turns = q(`select id,session_id,user_message,final_assistant_message,token_usage,started_at,finished_at,aborted_at,abort_reason from session_turns where coalesce(finished_at,aborted_at) is not null and coalesce(finished_at,aborted_at) >= ?`, Math.floor(since / 1000));
  const routineName = new Map(rows.map((r) => [r.id, r.name]));
  const byDay = new Map();
  const kw = cfg.commandRoutineKeyword;
  for (const t of turns) {
    const s = sById.get(t.session_id);
    if (!s) continue;
    const kind = triggerKind(s.trigger);
    const end = toMs(t.finished_at || t.aborted_at);
    const sum = cleanText(lastAssistantText(t.final_assistant_message), 1200);
    const rname = s.routine_id ? (routineName.get(s.routine_id) || s.title) : null;
    if (kw && rname && rname.includes(kw) && /대기 중인 지시 없음|NO_COMMANDS/.test(sum) && sum.length < 120) continue;
    const tu = parseJson(t.token_usage, {}) || {};
    let stt = t.aborted_at ? 'aborted' : 'ok';
    if (s.status === 'errored') {
      const lt = lastTurn(s.id);
      if (lt && lt.id === t.id) stt = 'error';
    }
    const parent = s.parent_id ? sById.get(s.parent_id) : null;
    const e = {
      id: `${cfg.machine}:${t.id}`,
      t: end,
      s: toMs(t.started_at),
      sid: s.id,
      title: rname || s.title,
      kind,
      rid: s.routine_id || null,
      st: stt,
      tok: tu.totalTokens || null,
    };
    if (kind === 'chat' || kind === 'telegram') { const rq = cleanText(userRequestText(t.user_message), 300); if (rq) e.req = rq; }
    if (kind === 'subagent' && parent) e.parent = parent.title;
    if (t.abort_reason) e.why = cleanText(String(t.abort_reason), 120);
    e.sum = sum;
    const d = kstDate(end);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(e);
  }
  // 최근 며칠은 기록이 없어도 빈 파일을 만들지 않음(있는 날만)
  const logs = [];
  for (const [d, list] of byDay) {
    list.sort((a, b) => b.t - a.t);
    logs.push({ path: `logs/${cfg.machine}/${d}.json`, date: d, entries: list });
  }
  db.close();
  return { status, logs, backfill };
}

function logFileText(machine, date, entries) {
  return `{"machine":${JSON.stringify(machine)},"date":${JSON.stringify(date)},"entries":[\n` + entries.map((e) => JSON.stringify(e)).join(',\n') + `\n]}\n`;
}

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');

// ---------- GitHub ----------
async function gh(method, url, body) {
  const tk = token();
  if (!tk) throw new Error('토큰이 없습니다 (' + cfg.tokenFile + ')');
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch('https://api.github.com' + url, {
        method,
        headers: {
          Authorization: 'Bearer ' + tk,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'aside-dashboard-collector',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    const txt = await res.text();
    if ((res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < 2) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1) + Math.random() * 1000)); continue; }
    return { status: res.status, json: parseJson(txt, null), txt };
  }
}
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const repoUrl = (p) => `/repos/${cfg.owner}/${cfg.repo}${p}`;

async function getFile(p) {
  const r = await gh('GET', repoUrl(`/contents/${enc(p)}?ref=${cfg.branch}`));
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`읽기 실패 ${p}: ${r.status} ${r.txt.slice(0, 200)}`);
  return { sha: r.json.sha, text: Buffer.from(r.json.content || '', 'base64').toString('utf8') };
}

// 2026-12-11: 맥미니·맥북·화면이 같은 브랜치에 동시에 커밋하면 409 "is at X but expected Y"(브랜치 경합)나 500이 난다.
// 그때는 잠깐 쉬고 같은 내용으로 다시 시도하고, 파일 sha가 달라진 경우만 새 sha를 받아 다시 쓴다.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function putFile(p, text, message, sha) {
  const body = { message, content: Buffer.from(text, 'utf8').toString('base64'), branch: cfg.branch };
  if (sha) body.sha = sha;
  let r;
  for (let i = 0; i < 7; i++) {
    r = await gh('PUT', repoUrl(`/contents/${enc(p)}`), body);
    if (r.status === 200 || r.status === 201) return r.json.content.sha;
    const msg = (r.json && r.json.message) || r.txt || '';
    if (r.status === 409 && /but expected/i.test(msg)) { await sleep(Math.min(8000, 600 * 2 ** i) + Math.random() * 1200); continue; }
    if (r.status >= 500 || r.status === 429) { await sleep(Math.min(8000, 800 * 2 ** i) + Math.random() * 1200); continue; }
    if (r.status === 409 || r.status === 422) {
      const cur = await getFile(p);
      if (cur) body.sha = cur.sha; else delete body.sha;
      await sleep(300 + Math.random() * 500);
      continue;
    }
    break;
  }
  throw new Error(`올리기 실패 ${p}: ${r.status} ${(r.txt || '').slice(0, 200)}`);
}

// 자기 기기 파일만 덮어씀: status/<기기>.json, logs/<기기>/*.json
async function pushOwned(p, text, message, cmpText, st) {
  const h = hash(cmpText ?? text);
  const prev = st.pushed[p];
  const hb = cfg.heartbeatMinutes * 60e3;
  if (prev && prev.hash === h && (cmpText === undefined || Date.now() - prev.at < hb)) return false;
  let sha = prev && prev.sha;
  if (!sha) { const cur = await getFile(p); sha = cur ? cur.sha : undefined; }
  const newSha = await putFile(p, text, message, sha);
  st.pushed[p] = { sha: newSha, hash: h, at: Date.now() };
  return true;
}

async function runCollect(args) {
  const quiet = args.includes("--quiet");
  const lockPath = path.join(HERE, "collect.lock");
  try {
    const st0 = fs.statSync(lockPath);
    if (Date.now() - st0.mtimeMs < 5 * 60e3) { if (!quiet) console.log("다른 수집이 진행 중이라 이번엔 건너뜀"); return; }
  } catch {}
  fs.writeFileSync(lockPath, String(process.pid));
  try {
    // 2026-12-11: 기기마다 올리는 때를 어긋나게(맥미니 0~10초, 그 밖 기기 30~40초) 해서 같은 순간 커밋이 겹치지 않게.
    if (quiet) await sleep(((cfg.machine === 'mini' ? 0 : 30) + Math.random() * 10) * 1000);
    if (quiet) await selfUpdate();
    await runCollectInner(args, quiet);
  } finally { try { fs.unlinkSync(lockPath); } catch {} }
}

// 공개 저장소의 최신 수집기로 한 시간에 한 번 스스로 바꿈(맥북처럼 따로 내려받은 기기도 고친 내용을 받게). config.json에 "autoUpdate": false면 하지 않음.
async function selfUpdate() {
  if (cfg.autoUpdate === false) return;
  const st = readJson(STATE_PATH, {});
  if (st.lastUpdateCheck && Date.now() - st.lastUpdateCheck < 3600e3) return;
  st.lastUpdateCheck = Date.now(); writeJson(STATE_PATH, st);
  try {
    const r = await fetch('https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/dash.mjs', { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!r.ok) return;
    const t = await r.text();
    const m = t.match(/const VERSION = '([\d.]+)'/);
    if (!m || !t.includes('async function runCollect')) return;
    const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
    if (!newer(m[1], VERSION)) return;
    const me = fileURLToPath(import.meta.url);
    fs.writeFileSync(me + '.new', t); fs.copyFileSync(me, me + '.prev'); fs.renameSync(me + '.new', me);
    console.log(`수집기 새 버전으로 바꿈: ${VERSION} → ${m[1]} (다음 회차부터 적용)`);
  } catch {}
}

async function runCollectInner(args, quiet) {
  const dryIdx = args.indexOf('--dry');
  const dryDir = dryIdx >= 0 ? args[dryIdx + 1] : null;
  const st = readJson(STATE_PATH, {});
  st.pushed = st.pushed || {};
  const { status, logs, backfill } = collect();
  const statusText = JSON.stringify(status, null, 1) + '\n';
  const statusCmp = JSON.stringify({ ...status, generatedAt: 0 });
  if (dryDir) {
    fs.mkdirSync(path.join(dryDir, 'status'), { recursive: true });
    fs.mkdirSync(path.join(dryDir, 'logs', cfg.machine), { recursive: true });
    fs.writeFileSync(path.join(dryDir, 'status', cfg.machine + '.json'), statusText);
    for (const l of logs) fs.writeFileSync(path.join(dryDir, l.path), logFileText(cfg.machine, l.date, l.entries));
    console.log(`DRY 저장: 루틴 ${status.routines.length}개, 실행/대기 ${status.active.length}건, 기록 ${logs.length}일치 → ${dryDir}`);
    return;
  }
  let pushedCount = 0; const fails = [];
  try { if (await pushOwned(`status/${cfg.machine}.json`, statusText, `상태 ${cfg.label}`, statusCmp, st)) pushedCount++; } catch (e) { fails.push(e.message); }
  for (const l of logs.sort((a, b) => a.date.localeCompare(b.date))) {
    const text = logFileText(cfg.machine, l.date, l.entries);
    try { if (await pushOwned(l.path, text, `기록 ${cfg.label} ${l.date}`, undefined, st)) pushedCount++; } catch (e) { fails.push(e.message); }
  }
  if (fails.length) console.error('오류(다음 수집에서 다시 올림): ' + fails.join(' / ').slice(0, 400));
  if (backfill) st.backfilled = true;
  st.lastCollect = Date.now();
  writeJson(STATE_PATH, st);
  if (!quiet || pushedCount) console.log(`${new Date(Date.now() + KST).toISOString().slice(0, 16).replace("T", " ")} 수집 완료: 루틴 ${status.routines.length}개, 실행/대기 ${status.active.length}건, 기록 ${logs.length}일치, 올린 파일 ${pushedCount}개`);
}

// ---------- 업무지시 ----------
async function listCommands() {
  const r = await gh('GET', repoUrl(`/contents/commands?ref=${cfg.branch}`));
  if (r.status === 404) return [];
  if (r.status !== 200) throw new Error('업무지시 목록 실패: ' + r.status);
  const st = readJson(STATE_PATH, {});
  st.cmdCache = st.cmdCache || {};
  const out = [];
  for (const f of r.json.filter((x) => x.type === 'file' && x.name.endsWith('.json'))) {
    const c = st.cmdCache[f.path];
    if (c && c.sha === f.sha && c.final) continue; // 끝난 지시는 다시 읽지 않음
    const file = await getFile(f.path);
    if (!file) continue;
    const cmd = parseJson(file.text, null);
    if (!cmd) continue;
    const final = ['done', 'failed', 'cancelled'].includes(cmd.status);
    st.cmdCache[f.path] = { sha: file.sha, final };
    out.push({ path: f.path, sha: file.sha, cmd });
  }
  writeJson(STATE_PATH, Object.assign(readJson(STATE_PATH, {}), { cmdCache: st.cmdCache }));
  return out;
}

async function runDue() {
  const now = Date.now();
  const list = (await listCommands()).filter(({ cmd }) =>
    cmd.status === 'pending' &&
    (!cmd.target || cmd.target === 'any' || cmd.target === cfg.machine) &&
    (!cmd.runAt || toMs(cmd.runAt) <= now));
  if (!list.length) { console.log('NO_COMMANDS'); return; }
  list.sort((a, b) => (toMs(a.cmd.runAt || a.cmd.createdAt) || 0) - (toMs(b.cmd.runAt || b.cmd.createdAt) || 0));
  console.log(`처리할 업무지시 ${list.length}건 (${cfg.label})`);
  for (const { cmd } of list) {
    console.log('---');
    console.log(`ID: ${cmd.id}`);
    console.log(`프로젝트: ${cmd.projectName || cmd.projectId || '미지정'}`);
    console.log(`보낸 시각: ${new Date(toMs(cmd.createdAt) + KST).toISOString().slice(0, 16).replace('T', ' ')} (KST)`);
    if (cmd.runAt) console.log(`예약 시각: ${new Date(toMs(cmd.runAt) + KST).toISOString().slice(0, 16).replace('T', ' ')} (KST)`);
    console.log('지시 내용:');
    console.log(cmd.text);
  }
}

async function updateCommand(id, patchFn) {
  const p = `commands/${id}.json`;
  for (let i = 0; i < 6; i++) {
    if (i) await sleep(Math.min(6000, 500 * 2 ** i) + Math.random() * 800);
    const f = await getFile(p);
    if (!f) throw new Error('업무지시를 찾지 못함: ' + id);
    const cmd = JSON.parse(f.text);
    const next = patchFn(cmd);
    if (!next) return null;
    const body = { message: `업무지시 ${next.status} ${id}`, content: Buffer.from(JSON.stringify(next, null, 1) + '\n').toString('base64'), branch: cfg.branch, sha: f.sha };
    const r = await gh('PUT', repoUrl(`/contents/${enc(p)}`), body);
    if (r.status === 200 || r.status === 201) return next;
    if (r.status !== 409 && r.status !== 422 && r.status < 500) throw new Error('업무지시 갱신 실패: ' + r.status + ' ' + r.txt.slice(0, 200));
  }
  throw new Error('업무지시 갱신 충돌이 계속됨');
}

async function runClaim(id) {
  const res = await updateCommand(id, (cmd) => {
    if (cmd.status !== 'pending') return null;
    return { ...cmd, status: 'running', claimedBy: cfg.machine, claimedLabel: cfg.label, startedAt: new Date().toISOString(), sessionId: process.env.ASIDE_SESSION_ID || cmd.sessionId || null };
  });
  console.log(res ? `CLAIMED ${id}` : `CLAIM_SKIPPED ${id} (이미 다른 곳에서 처리 중이거나 끝남)`);
}

async function runFinish(id, ok, file) {
  let text = '';
  if (!file || file === '-') text = fs.readFileSync(0, 'utf8');
  else if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf8');
  else text = file;
  const res = await updateCommand(id, (cmd) => ({ ...cmd, status: ok === 'ok' ? 'done' : 'failed', finishedAt: new Date().toISOString(), result: text.trim().slice(0, 6000), claimedBy: cmd.claimedBy || cfg.machine, claimedLabel: cmd.claimedLabel || cfg.label }));
  console.log(res ? `FINISHED ${id} ${res.status}` : 'FINISH_FAILED');
}

async function runCheck() {
  console.log('기기:', cfg.machine, cfg.label);
  try { console.log('Aside 기록 폴더:', findAsideRoot()); } catch (e) { console.log('Aside 기록 폴더: 못 찾음 -', e.message); }
  console.log('토큰:', token() ? '있음' : '없음 (' + cfg.tokenFile + ')');
  if (!token()) return;
  const r = await gh('GET', repoUrl(''));
  console.log('데이터 저장소:', r.status === 200 ? `${r.json.full_name} 연결됨 (비공개: ${r.json.private})` : '연결 실패 ' + r.status);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'collect') await runCollect(rest);
  else if (cmd === 'due') await runDue();
  else if (cmd === 'claim') await runClaim(rest[0]);
  else if (cmd === 'finish') await runFinish(rest[0], rest[1], rest[2]);
  else if (cmd === 'check') await runCheck();
  else { console.log('사용법: node dash.mjs collect|due|claim ID|finish ID ok|fail FILE|check'); process.exit(1); }
} catch (e) {
  console.error('오류:', e.message);
  process.exit(2);
}
