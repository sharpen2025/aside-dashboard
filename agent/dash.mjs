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
//   node dash.mjs show ID            업무지시 전체 내용(JSON) 보기
//   node dash.mjs spec 루틴ID          이 컴퓨터 루틴의 설정·지시문·루틴 기억을 JSON으로 출력(백업·옮기기용)
//   node dash.mjs send 기기 FILE [--kind K] [--project P] [--after ID]   다른 기기(또는 any)에 업무지시 보내기
//   node dash.mjs export-move ID     '루틴 옮기기' 지시 처리: 백업 + 받는 기기에 '루틴 받기' + 이 기기에 '마무리' 지시 만들기
//
// 설정: 같은 폴더의 config.json, 토큰: config.tokenFile (기본: 같은 폴더의 token, 권한 600)

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const VERSION = '1.2.1';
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
  const rows = q(`select id,name,prompt,rrule,status,next_run_at,paused_at,created_at,updated_at,session_config,type,deleted_at from routines`);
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
      pv: String(r.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 220),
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
  // 2026-12-18: GitHub 연결이 느려도 80초 안에 끝냄(업무지시함 루틴의 명령 제한 120초 안에 due까지 돌도록). 잠금도 풀고 나감.
  const deadline = setTimeout(() => { try { fs.unlinkSync(lockPath); } catch {} console.log('수집 시간 초과(80초), 이번 회차는 건너뜀'); process.exit(0); }, 80e3);
  deadline.unref();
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
  await syncRoutineGuide(st.lastUpdateCheck && Date.now() - st.lastUpdateCheck < 3600e3);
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

// 업무지시 처리 절차(ROUTINE.md)를 공개 저장소 최신본으로 맞춤. 파일이 없거나 옛 형식이면 바로, 아니면 한 시간에 한 번.
async function syncRoutineGuide(recent) {
  try {
    const dst = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ROUTINE.md');
    const cur = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
    if (recent && cur.startsWith('# 업무지시함 처리 절차')) return;
    const r = await fetch('https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/ROUTINE.md', { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!r.ok) return;
    const t = await r.text();
    if (!t.startsWith('# 업무지시함 처리 절차') || t === cur) return;
    if (cur) fs.writeFileSync(dst + '.prev', cur);
    fs.writeFileSync(dst, t);
    console.log('업무지시 처리 절차(ROUTINE.md)를 최신본으로 바꿈');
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
  const list0 = (await listCommands()).filter(({ cmd }) =>
    cmd.status === 'pending' &&
    (!cmd.target || cmd.target === 'any' || cmd.target === cfg.machine) &&
    (!cmd.runAt || toMs(cmd.runAt) <= now));
  // after: 앞 단계 지시가 끝난(완료·실패·취소) 뒤에만 처리
  const list = [];
  for (const it of list0) {
    if (!it.cmd.after) { list.push(it); continue; }
    const f = await getFile(`commands/${it.cmd.after}.json`);
    const prev = f ? parseJson(f.text, null) : null;
    const pst = prev ? prev.status : 'missing';
    if (pst === 'pending' || pst === 'running') continue;
    it.prev = { id: it.cmd.after, status: pst, result: prev && prev.result ? String(prev.result).slice(0, 1500) : '' };
    list.push(it);
  }
  if (!list.length) { console.log('NO_COMMANDS'); return; }
  list.sort((a, b) => (toMs(a.cmd.runAt || a.cmd.createdAt) || 0) - (toMs(b.cmd.runAt || b.cmd.createdAt) || 0));
  console.log(`처리할 업무지시 ${list.length}건 (${cfg.label})`);
  for (const { cmd, prev } of list) {
    console.log('---');
    console.log(`ID: ${cmd.id}`);
    if (cmd.kind) console.log(`종류: ${cmd.kind}`);
    if (prev) console.log(`앞 단계: ${prev.id} → ${prev.status}${prev.result ? `\n앞 단계 결과:\n${prev.result}` : ''}`);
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

// ---------- 루틴 옮기기·합치기 도우미 (1.1.0) ----------
function newCmdId() {
  const d = new Date(Date.now() + KST).toISOString();
  return `c${d.slice(0, 10).replace(/-/g, '')}-${d.slice(11, 19).replace(/:/g, '')}-${crypto.randomBytes(3).toString('hex').slice(0, 4)}`;
}
async function putCommand(cmd) {
  await putFile(`commands/${cmd.id}.json`, JSON.stringify(cmd, null, 1) + '\n', `업무지시 ${cmd.kind || ''} ${cmd.id}`.replace(/\s+/g, ' '));
  return cmd;
}
async function runShow(id) {
  const f = await getFile(`commands/${id}.json`);
  if (!f) { console.log('NOT_FOUND ' + id); return; }
  console.log(f.text.trim());
}

// 이 컴퓨터 루틴의 전체 설정. 지시문이 읽게 된 작은 지시 파일(.md/.txt/.json)과 루틴 기억(MEMORY.md)도 함께 담는다.
function readSpec(id) {
  const root = findAsideRoot();
  const db = new DatabaseSync(path.join(root, 'state.db'), { readOnly: true });
  const r = db.prepare(`select id,name,prompt,rrule,status,parent_session_id,project_id,channel_id,metadata,session_config,deleted_at from routines where id=?`).get(id);
  db.close();
  if (!r) return null;
  const sc = parseJson(r.session_config, {}) || {};
  const memPath = path.join(root, 'memory', 'routines', id, 'MEMORY.md');
  let memory = '';
  try { memory = fs.readFileSync(memPath, 'utf8'); } catch {}
  const files = [];
  const seen = new Set();
  for (const m of String(r.prompt || '').matchAll(/(\/Users\/[^\s"'`)<>\]]+?\.(?:md|txt|json))(?=[\s"'`)<>\],.]|$)/g)) {
    const p = m[1];
    if (seen.has(p)) continue; seen.add(p);
    try { const st = fs.statSync(p); if (st.isFile() && st.size <= 60000) files.push({ path: p, text: fs.readFileSync(p, 'utf8') }); else files.push({ path: p, skipped: st.isFile() ? `크기 ${st.size}바이트라 담지 않음` : '파일 아님' }); }
    catch { files.push({ path: p, skipped: '이 컴퓨터에 없음' }); }
    if (files.length >= 8) break;
  }
  return {
    id: r.id, name: r.name, rrule: r.rrule, status: r.status, deleted: !!r.deleted_at,
    model: sc.model || null, permissionMode: sc.permissionMode || null, sessionConfig: sc,
    parentSessionId: r.parent_session_id || null, channelId: r.channel_id || null,
    machine: cfg.machine, machineLabel: cfg.label, accountRoot: root,
    prompt: r.prompt, memory, memoryPath: memPath, files, exportedAt: new Date().toISOString(),
  };
}
function runSpec(id) {
  const s = readSpec(id);
  if (!s) { console.log('NOT_FOUND ' + id); process.exitCode = 1; return; }
  console.log(JSON.stringify(s, null, 1));
}

function argOf(args, name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; }
async function runSend(args) {
  const target = args[0], file = args[1];
  if (!target || !file) throw new Error('사용법: send 기기 FILE [--kind K] [--project P] [--after ID]');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : file;
  const cmd = { id: newCmdId(), createdAt: new Date().toISOString(), projectId: argOf(args, '--project') || 'ops', projectName: argOf(args, '--project-name') || '루틴 관리', target, runAt: null, text: text.trim(), status: 'pending', from: 'agent:' + cfg.machine };
  const k = argOf(args, '--kind'); if (k) cmd.kind = k;
  const a = argOf(args, '--after'); if (a) cmd.after = a;
  await putCommand(cmd);
  console.log(`SENT ${cmd.id} → ${target}`);
}

const MACHINE_LABEL = { mini: '맥미니', macbook: '맥북' };
function importText(src, dst, moveId, cleanupId, specs) {
  const L = [];
  L.push(`[루틴 받기] ${src.label}에서 옮겨 오는 루틴 ${specs.length}개를 이 컴퓨터(${dst})에 만들어 주세요. 사용자가 업무 관제실에서 확인창을 거쳐 요청한 '루틴 옮기기'(지시 ${moveId})의 두 번째 단계예요.`);
  L.push(`원래 루틴은 ${src.label}에서 이미 꺼져 있어요(같은 일이 두 번 돌지 않게). 여기서 만들기가 끝나면 ${src.label}의 마무리 지시(${cleanupId})가 원래 루틴을 지워요.`);
  L.push('');
  L.push('처리 순서');
  L.push(`1) 아래 루틴마다 같은 이름·주기(rrule)·모델로 새 루틴을 만들어요. routine_update 도구가 이 세션에 없으면 notify_parent로 부모 세션에 이 지시 ID와 내용을 넘겨 만들기를 맡기고, 부모가 만든 뒤 dash.mjs finish 로 끝내요.`);
  L.push(`2) 지시문 속 경로는 이 컴퓨터 경로로 바꿔요. ${src.label} 계정 폴더는 ${specs[0] ? specs[0].accountRoot : ''} 이에요. '함께 온 파일'은 같은 자리(바꾼 경로)에 저장하고, 이미 있으면 덮어쓰지 말고 내용이 다를 때만 .from_${src.machine} 붙여 저장해요.`);
  L.push('3) 루틴 기억이 있으면 새 루틴 ID의 memory/routines/<새ID>/MEMORY.md 로 옮겨 적어요.');
  L.push("4) 지시문이 쓰는 작업 폴더·스크립트가 이 컴퓨터에 없거나, 게시할 사이트(인스타·네이버 등)에 이 컴퓨터 브라우저가 로그인돼 있지 않으면 결과에 '확인 필요: ...'로 적어요. 루틴은 만들되, 그런 경우 꺼 둔 채로 만들고 이유를 적어요.");
  L.push(`5) 결과 파일 첫 줄에 'CREATED 원래ID=새ID' 를 루틴마다 적고(마무리 단계가 이 줄을 봐요), 다 만들었으면 finish <이 지시 ID> ok, 하나도 못 만들었으면 fail 로 끝내요.`);
  for (const s of specs) {
    L.push('');
    L.push(`===== 루틴: ${s.name} (원래 ID ${s.id}) =====`);
    L.push(`주기(rrule): ${String(s.rrule).replace(/\n/g, ' / ')}`);
    L.push(`모델: ${s.model ? JSON.stringify(s.model) : '기본'} · 권한: ${s.permissionMode || '기본'}`);
    L.push('----- 지시문 시작 -----');
    L.push(s.prompt);
    L.push('----- 지시문 끝 -----');
    if (s.memory) { L.push('----- 루틴 기억(MEMORY.md) 시작 -----'); L.push(s.memory.slice(0, 20000)); L.push('----- 루틴 기억 끝 -----'); }
    for (const f of s.files) {
      if (f.skipped) { L.push(`(함께 못 온 파일: ${f.path} - ${f.skipped})`); continue; }
      L.push(`----- 함께 온 파일: ${f.path} -----`); L.push(f.text); L.push('----- 파일 끝 -----');
    }
  }
  return L.join('\n');
}
function cleanupText(src, dst, moveId, importId, specs) {
  return [
    `[루틴 옮기기 마무리] ${dst}의 '루틴 받기'(지시 ${importId})가 끝난 뒤 처리하는 마지막 단계예요(처음 요청: ${moveId}, 사용자가 확인창을 거쳐 보냄).`,
    '대상(이 컴퓨터에서 꺼 둔 원래 루틴):',
    ...specs.map((s) => `- ${s.name} (ID ${s.id}) 백업: moved_routines/${s.id}.json`),
    '',
    `1) '앞 단계' 줄의 상태와 결과를 봐요(더 필요하면 node dash.mjs show ${importId}).`,
    "2) 앞 단계가 done 이고 결과에 'CREATED 원래ID=새ID' 가 있는 루틴은 이 컴퓨터에서 삭제해요(백업 있음). CREATED 줄이 없는 루틴은 지우지 말고 다시 켜요.",
    "3) 앞 단계가 failed·cancelled·missing 이면 위 루틴을 모두 다시 켜고(일시정지 해제) 결과에 '옮기기 실패, 원래 자리에서 다시 켬'이라고 적어요.",
    '4) 삭제·켜기는 routine_update 도구로 하고, 이 세션에 없으면 notify_parent로 부모 세션에 맡긴 뒤 부모가 확인하고 dash.mjs finish 로 끝내요.',
  ].join('\n');
}

// '루틴 옮기기' 지시(kind routine-move)를 처리: 백업하고, 받는 컴퓨터에 '루틴 받기', 이 컴퓨터에 '마무리' 지시를 만든다.
// 받기는 이 지시가 끝난(=원래 루틴을 끈) 뒤에, 마무리는 받기가 끝난 뒤에 처리된다(after).
async function runExportMove(id) {
  const f = await getFile(`commands/${id}.json`);
  if (!f) throw new Error('업무지시를 찾지 못함: ' + id);
  const cmd = JSON.parse(f.text);
  if (cmd.kind !== 'routine-move') throw new Error('루틴 옮기기 지시가 아님: ' + (cmd.kind || '일반'));
  if (cmd.exported) { console.log(`ALREADY_EXPORTED import=${cmd.exported.importId} cleanup=${cmd.exported.cleanupId}`); return; }
  const to = cmd.to;
  if (!to || to === cfg.machine) throw new Error('옮길 컴퓨터가 없거나 이 컴퓨터와 같음');
  const dir = path.join(HERE, 'moved_routines');
  fs.mkdirSync(dir, { recursive: true });
  const specs = [], missing = [];
  for (const r of cmd.routines || []) {
    if (r.m && r.m !== cfg.machine) continue;
    const s = readSpec(r.id);
    if (!s || s.deleted) { missing.push(r.id); continue; }
    fs.writeFileSync(path.join(dir, `${r.id}.json`), JSON.stringify(s, null, 1));
    specs.push(s);
  }
  if (!specs.length) throw new Error('옮길 루틴을 이 컴퓨터에서 찾지 못함: ' + missing.join(', '));
  const dstLabel = MACHINE_LABEL[to] || to;
  const importId = newCmdId();
  await sleep(1100);
  const cleanupId = newCmdId();
  const base = { createdAt: new Date().toISOString(), projectId: cmd.projectId || 'ops', projectName: cmd.projectName || '루틴 관리', runAt: null, status: 'pending', from: 'agent:' + cfg.machine, moveId: id, routines: specs.map((s) => ({ id: s.id, name: s.name, m: cfg.machine })) };
  await putCommand({ ...base, id: importId, kind: 'routine-import', target: to, after: id, source: cfg.machine, cleanupId, text: importText({ label: cfg.label, machine: cfg.machine }, dstLabel, id, cleanupId, specs) });
  await putCommand({ ...base, id: cleanupId, kind: 'routine-move-cleanup', target: cfg.machine, after: importId, text: cleanupText({ label: cfg.label }, dstLabel, id, importId, specs) });
  await updateCommand(id, (c) => ({ ...c, exported: { importId, cleanupId, at: new Date().toISOString(), backups: specs.map((s) => `moved_routines/${s.id}.json`) } }));
  console.log(`EXPORTED ${specs.length}개 → ${dstLabel}`);
  console.log(`백업: ${specs.map((s) => path.join(dir, s.id + '.json')).join(', ')}`);
  console.log(`받기 지시: ${importId} (이 지시 ${id}가 끝나면 ${dstLabel}에서 처리)`);
  console.log(`마무리 지시: ${cleanupId} (받기가 끝나면 이 컴퓨터에서 처리)`);
  if (missing.length) console.log(`못 찾은 루틴: ${missing.join(', ')}`);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'collect') await runCollect(rest);
  else if (cmd === 'show') await runShow(rest[0]);
  else if (cmd === 'spec') runSpec(rest[0]);
  else if (cmd === 'send') await runSend(rest);
  else if (cmd === 'export-move') await runExportMove(rest[0]);
  else if (cmd === 'due') await runDue();
  else if (cmd === 'claim') await runClaim(rest[0]);
  else if (cmd === 'finish') await runFinish(rest[0], rest[1], rest[2]);
  else if (cmd === 'check') await runCheck();
  else { console.log('사용법: node dash.mjs collect|due|claim ID|finish ID ok|fail FILE|check|show ID|spec 루틴ID|send 기기 FILE [--kind K] [--project P] [--after ID]|export-move ID'); process.exit(1); }
} catch (e) {
  console.error('오류:', e.message);
  process.exit(2);
}
