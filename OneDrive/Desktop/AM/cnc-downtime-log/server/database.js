import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

const users = [
  ['u-ravi', 'Ravi', '1111', 'operator'],
  ['u-meena', 'Meena', '2222', 'operator'],
  ['u-karthik', 'Karthik', '3333', 'operator'],
  ['u-anitha', 'Anitha', '4444', 'supervisor'],
  ['u-suresh', 'Suresh', '5555', 'manager'],
];

const machineGroups = Array.from({ length: 6 }, (_, index) => {
  const cell = `C${index + 1}`;
  return Array.from({ length: 4 }, (_, machineIndex) => [
    `M${String(index * 4 + machineIndex + 1).padStart(2, '0')}`,
    cell,
    `TAB-${cell}`,
  ]);
}).flat();

const taxonomy = [
  ['breakdown', 'Machine breakdown', false, [
    ['mechanical', 'Mechanical fault', 'none'], ['electrical', 'Electrical fault', 'none'],
    ['hydraulic', 'Hydraulic/coolant', 'none'], ['spindle', 'Spindle/axis', 'none'],
    ['controller', 'Controller/software', 'comment10'],
  ]],
  ['tooling', 'Tooling', false, [
    ['scheduled-tool', 'Scheduled tool change', 'none'], ['tool-broken', 'Tool broken', 'comment10'],
    ['tool-offset', 'Tool offset adj', 'none'], ['tool-room', 'Waiting for tool room', 'none'],
  ]],
  ['changeover', 'Changeover / setup', false, [
    ['new-job', 'New job setup', 'none'], ['fixture-change', 'Fixture change', 'none'],
    ['program-loading', 'Program loading & first-piece', 'none'],
  ]],
  ['material', 'Waiting for material', false, [
    ['raw-material', 'Raw material unavailable', 'part'], ['fixtures-gauges', 'Fixtures/gauges', 'part'],
    ['quality-clearance', 'Quality clearance', 'part'], ['wrong-location', 'Wrong location', 'part'],
  ]],
  ['people', 'Waiting for people', false, [
    ['operator-absent', 'Operator absent', 'none'], ['waiting-support', 'Waiting for supervisor / maintenance / programmer', 'none'],
  ]],
  ['program', 'Program / drawing', false, [
    ['drawing-revision', 'Drawing missing/wrong rev', 'comment10'], ['program-error', 'Program error', 'comment10'],
    ['customer-approval', 'Customer approval', 'comment10'],
  ]],
  ['quality-safety', 'Quality hold / Safety', false, [
    ['quality-hold', 'Quality: 1st-piece/inspector/rework', 'comment10'],
    ['safety-hold', 'Safety: Near miss/injury/inspection', 'comment10'],
  ]],
  ['breaks', 'Breaks', false, [
    ['tea-meal', 'Tea/meal break', 'none'], ['handover', 'Shift handover', 'none'],
    ['safety-briefing', 'Safety briefing', 'none'],
  ]],
  ['planned', 'Planned maint / No prod', true, [
    ['maintenance', 'PM/Calibration/Cleaning', 'none'], ['no-order', 'No order / Holiday / Trial run', 'none'],
  ]],
];

const stops = [
  ['S-1001', 'M01', '2026-11-10T06:12:00+05:30', '2026-11-10T06:31:00+05:30'],
  ['S-1003', 'M05', '2026-11-10T13:40:00+05:30', '2026-11-10T14:25:00+05:30'],
  ['S-1004', 'M05', '2026-11-10T14:25:00+05:30', '2026-11-10T14:40:00+05:30'],
  ['S-1005', 'M09', '2026-11-10T21:30:00+05:30', '2026-11-10T22:30:00+05:30'],
  ['S-1006', 'M09', '2026-11-10T22:50:00+05:30', null],
  ['S-1007', 'M13', '2026-11-11T05:40:00+05:30', '2026-11-11T06:20:00+05:30'],
  ['S-1008', 'M21', '2026-11-10T10:00:00+05:30', '2026-11-10T10:03:00+05:30'],
  ['S-1009', 'M21', '2026-11-10T10:03:00+05:30', '2026-11-10T10:41:00+05:30'],
];

export function createDatabase(filename = ':memory:') {
  const db = new Database(filename);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, pin_hash TEXT NOT NULL, role TEXT NOT NULL
        CHECK(role IN ('operator', 'supervisor', 'manager'))
    );
    CREATE TABLE IF NOT EXISTS machines (
      id TEXT PRIMARY KEY, cell_id TEXT NOT NULL, tablet_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS taxonomy_versions (
      version INTEGER PRIMARY KEY, effective_at TEXT NOT NULL, label TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reasons (
      version INTEGER NOT NULL, code TEXT NOT NULL, label TEXT NOT NULL, supervisor_only INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(version, code), FOREIGN KEY(version) REFERENCES taxonomy_versions(version)
    );
    CREATE TABLE IF NOT EXISTS sub_reasons (
      version INTEGER NOT NULL, code TEXT NOT NULL, reason_code TEXT NOT NULL, label TEXT NOT NULL,
      input_rule TEXT NOT NULL DEFAULT 'none', PRIMARY KEY(version, code),
      FOREIGN KEY(version, reason_code) REFERENCES reasons(version, code)
    );
    CREATE TABLE IF NOT EXISTS stops (
      id TEXT PRIMARY KEY, machine_id TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT,
      version INTEGER NOT NULL DEFAULT 1, FOREIGN KEY(machine_id) REFERENCES machines(id)
    );
    CREATE TABLE IF NOT EXISTS tag_segments (
      id TEXT PRIMARY KEY, stop_id TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT,
      reason_code TEXT NOT NULL, sub_reason_code TEXT NOT NULL, taxonomy_version INTEGER NOT NULL,
      part_number TEXT, comment TEXT, created_by TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY(stop_id) REFERENCES stops(id), FOREIGN KEY(created_by) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS stop_groups (
      id TEXT PRIMARY KEY, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(created_by) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL, stop_id TEXT NOT NULL UNIQUE,
      PRIMARY KEY(group_id, stop_id), FOREIGN KEY(group_id) REFERENCES stop_groups(id),
      FOREIGN KEY(stop_id) REFERENCES stops(id)
    );
    CREATE TABLE IF NOT EXISTS shift_signoffs (
      id TEXT PRIMARY KEY, work_date TEXT NOT NULL, shift TEXT NOT NULL, snapshot_json TEXT NOT NULL,
      snapshot_hash TEXT NOT NULL, actor_id TEXT NOT NULL, signed_at TEXT NOT NULL,
      UNIQUE(work_date, shift), FOREIGN KEY(actor_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY, operation_id TEXT UNIQUE NOT NULL, entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL, reason TEXT,
      before_json TEXT, after_json TEXT, created_at TEXT NOT NULL,
      FOREIGN KEY(actor_id) REFERENCES users(id)
    );
    CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_events
      BEGIN SELECT RAISE(ABORT, 'audit events are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_events
      BEGIN SELECT RAISE(ABORT, 'audit events are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS signoff_no_update BEFORE UPDATE ON shift_signoffs
      BEGIN SELECT RAISE(ABORT, 'shift snapshots are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS signoff_no_delete BEFORE DELETE ON shift_signoffs
      BEGIN SELECT RAISE(ABORT, 'shift snapshots are immutable'); END;
  `);
  seedDatabase(db);
  return db;
}

export function seedDatabase(db) {
  const insertUser = db.prepare('INSERT OR IGNORE INTO users (id,name,pin_hash,role) VALUES (?,?,?,?)');
  for (const [id, name, pin, role] of users) {
    insertUser.run(id, name, createHash('sha256').update(pin).digest('hex'), role);
  }
  const insertMachine = db.prepare('INSERT OR IGNORE INTO machines (id,cell_id,tablet_id) VALUES (?,?,?)');
  for (const machine of machineGroups) insertMachine.run(...machine);
  db.prepare('INSERT OR IGNORE INTO taxonomy_versions (version,effective_at,label) VALUES (3,?,?)')
    .run('2026-11-10T00:00:00+05:30', 'Assessment v3');
  const insertReason = db.prepare('INSERT OR IGNORE INTO reasons (version,code,label,supervisor_only) VALUES (3,?,?,?)');
  const insertSub = db.prepare('INSERT OR IGNORE INTO sub_reasons (version,code,reason_code,label,input_rule) VALUES (3,?,?,?,?)');
  for (const [code, label, supervisorOnly, subReasons] of taxonomy) {
    insertReason.run(code, label, supervisorOnly ? 1 : 0);
    for (const [subCode, subLabel, inputRule] of subReasons) insertSub.run(subCode, code, subLabel, inputRule);
  }
  const insertStop = db.prepare('INSERT OR IGNORE INTO stops (id,machine_id,start_at,end_at) VALUES (?,?,?,?)');
  for (const stop of stops) insertStop.run(...stop);
}

export function pinDigest(pin) {
  return createHash('sha256').update(pin).digest('hex');
}