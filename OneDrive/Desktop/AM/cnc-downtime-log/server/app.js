import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { pinDigest } from './database.js';
import { canonicalJson, createShiftReport, shiftBounds } from './domain.js';

class HttpError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function validateTag(db, tag, role) {
  const version = Number(tag.taxonomyVersion ?? 3);
  const reason = db.prepare('SELECT * FROM reasons WHERE version=? AND code=?').get(version, tag.reasonCode);
  const sub = db.prepare('SELECT * FROM sub_reasons WHERE version=? AND code=? AND reason_code=?')
    .get(version, tag.subReasonCode, tag.reasonCode);
  if (!reason || !sub) throw new HttpError(400, 'Choose a reason and sub-reason from the selected taxonomy version.');
  if (reason.supervisor_only && role !== 'supervisor') throw new HttpError(403, 'This reason is supervisor-only.');
  if (sub.input_rule === 'part' && !/^PN-\d{5}$/.test(tag.partNumber ?? '')) {
    throw new HttpError(400, 'Enter a part number in the format PN- followed by five digits.');
  }
  if (sub.input_rule === 'comment10' && (tag.comment ?? '').trim().length < 10) {
    throw new HttpError(400, 'Add a comment of at least 10 characters for this sub-reason.');
  }
  return { version, reasonCode: reason.code, subReasonCode: sub.code };
}

function currentStop(db, stopId) {
  const stop = db.prepare(`
    SELECT s.*, m.cell_id, m.tablet_id,
      (SELECT group_id FROM group_members WHERE stop_id=s.id) AS group_id
    FROM stops s JOIN machines m ON m.id=s.machine_id WHERE s.id=?
  `).get(stopId);
  if (!stop) throw new HttpError(404, 'Stop not found.');
  stop.tags = db.prepare(`
    SELECT t.*, r.label AS reason_label, sr.label AS sub_reason_label
    FROM tag_segments t
    JOIN reasons r ON r.version=t.taxonomy_version AND r.code=t.reason_code
    JOIN sub_reasons sr ON sr.version=t.taxonomy_version AND sr.code=t.sub_reason_code
    WHERE t.stop_id=? ORDER BY t.start_at
  `).all(stopId);
  return stop;
}

function requireCorrectionReason(db, stop, reason) {
  const rangeEnd = stop.end_at ?? new Date().toISOString();
  const signedOff = db.prepare('SELECT work_date,shift FROM shift_signoffs').all()
    .some((signoff) => {
      const bounds = shiftBounds(signoff.work_date, signoff.shift);
      return Date.parse(stop.start_at) < bounds.end && Date.parse(rangeEnd) > bounds.start;
    });
  if (signedOff && !reason?.trim()) throw new HttpError(400, 'A correction reason is required after shift sign-off.');
  return signedOff;
}

function recordAudit(db, { operationId, entityType, entityId, action, actor, reason, before, after }) {
  db.prepare(`INSERT INTO audit_events
    (id,operation_id,entity_type,entity_id,action,actor_id,reason,before_json,after_json,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    randomUUID(), operationId, entityType, entityId, action, actor.id, reason?.trim() || null,
    before === undefined ? null : JSON.stringify(before),
    after === undefined ? null : JSON.stringify(after), new Date().toISOString(),
  );
}

function applyTag(db, actor, stopId, body) {
  const operationId = body.operationId || randomUUID();
  const previous = db.prepare('SELECT * FROM audit_events WHERE operation_id=?').get(operationId);
  if (previous) return { stop: currentStop(db, stopId), duplicate: true };
  const stop = currentStop(db, stopId);
  if (Number(body.expectedVersion) !== stop.version) {
    throw new HttpError(409, 'This stop changed since it was opened. Review the current tag before retrying.', { current: stop });
  }
  if (actor.role === 'operator' && stop.tags.length) throw new HttpError(409, 'A tag already exists; ask a supervisor to resolve it.', { current: stop });
  const signedOff = requireCorrectionReason(db, stop, body.correctionReason);
  const taxonomyTag = validateTag(db, body, actor.role);
  const endAt = stop.end_at;
  const tag = {
    id: randomUUID(), stopId, startAt: stop.start_at, endAt,
    ...taxonomyTag, partNumber: body.partNumber?.trim() || null,
    comment: body.comment?.trim() || null,
  };
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM tag_segments WHERE stop_id=?').run(stopId);
    db.prepare(`INSERT INTO tag_segments
      (id,stop_id,start_at,end_at,reason_code,sub_reason_code,taxonomy_version,part_number,comment,created_by,updated_at)
      VALUES (@id,@stopId,@startAt,@endAt,@reasonCode,@subReasonCode,@version,@partNumber,@comment,@actorId,@updatedAt)`)
      .run({ ...tag, actorId: actor.id, updatedAt: new Date().toISOString() });
    db.prepare('UPDATE stops SET version=version+1 WHERE id=?').run(stopId);
    recordAudit(db, {
      operationId, entityType: 'stop', entityId: stopId,
      action: stop.tags.length ? 'tag.corrected' : 'tag.created', actor,
      reason: signedOff ? body.correctionReason : body.note,
      before: stop.tags, after: [tag],
    });
  });
  tx();
  return { stop: currentStop(db, stopId), duplicate: false };
}

export function createApp(db) {
  const app = express();
  const sessions = new Map();
  app.use(express.json({ limit: '128kb' }));

  app.post('/api/login', (req, res, next) => {
    try {
      const pin = String(req.body?.pin ?? '');
      if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'Enter your four-digit PIN.');
      const digest = pinDigest(pin);
      const user = db.prepare('SELECT id,name,role,pin_hash FROM users').all()
        .find((candidate) => safeEqual(candidate.pin_hash, digest));
      if (!user) throw new HttpError(401, 'PIN not recognized.');
      const token = randomUUID();
      sessions.set(token, { id: user.id, name: user.name, role: user.role, expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
      res.json({ token, user: { id: user.id, name: user.name, role: user.role } });
    } catch (error) { next(error); }
  });

  app.use('/api', (req, res, next) => {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) return next(new HttpError(401, 'Sign in to continue.'));
    req.user = session;
    next();
  });

  const managerOrSupervisor = (req, res, next) => {
    if (!['manager', 'supervisor'].includes(req.user.role)) return next(new HttpError(403, 'Supervisor or manager access required.'));
    next();
  };
  const supervisorOnly = (req, res, next) => {
    if (req.user.role !== 'supervisor') return next(new HttpError(403, 'Supervisor access required.'));
    next();
  };

  app.get('/api/bootstrap', (req, res) => {
    const machines = db.prepare('SELECT * FROM machines ORDER BY cell_id,id').all();
    const stops = db.prepare('SELECT * FROM stops ORDER BY start_at').all().map((stop) => currentStop(db, stop.id));
    const reasons = db.prepare('SELECT * FROM reasons WHERE version=3 ORDER BY rowid').all().map((reason) => ({
      ...reason,
      subReasons: db.prepare('SELECT code,label,input_rule FROM sub_reasons WHERE version=3 AND reason_code=? ORDER BY rowid')
        .all(reason.code),
    }));
    res.json({ machines, stops, reasons, taxonomyVersion: 3, user: req.user });
  });

  app.post('/api/stops/:id/tag', (req, res, next) => {
    try {
      if (!['operator', 'supervisor'].includes(req.user.role)) throw new HttpError(403, 'Tagging is not available for this role.');
      res.json(applyTag(db, req.user, req.params.id, req.body ?? {}));
    } catch (error) { next(error); }
  });

  app.post('/api/sync', (req, res, next) => {
    try {
      if (!['operator', 'supervisor'].includes(req.user.role)) throw new HttpError(403, 'Sync is not available for this role.');
      const operations = Array.isArray(req.body?.operations) ? req.body.operations.slice(0, 50) : [];
      const results = operations.map((operation) => {
        try {
          return { operationId: operation.operationId, ...applyTag(db, req.user, operation.stopId, operation) };
        } catch (error) {
          return { operationId: operation.operationId, status: error.status ?? 500, error: error.message, details: error.details };
        }
      });
      res.json({ results });
    } catch (error) { next(error); }
  });

  app.post('/api/stops/:id/split', supervisorOnly, (req, res, next) => {
    try {
      const stop = currentStop(db, req.params.id);
      if (Number(req.body.expectedVersion) !== stop.version) throw new HttpError(409, 'This stop changed; refresh before splitting.', { current: stop });
      const segment = stop.tags.find((item) => item.id === req.body.segmentId);
      if (!segment || !segment.end_at) throw new HttpError(400, 'Choose a closed tagged interval to split.');
      const splitTime = Date.parse(req.body.splitAt);
      if (!(splitTime > Date.parse(segment.start_at) && splitTime < Date.parse(segment.end_at))) throw new HttpError(400, 'Split point must be inside the tagged interval.');
      const left = validateTag(db, req.body.left ?? {}, req.user.role);
      const right = validateTag(db, req.body.right ?? {}, req.user.role);
      const signedOff = requireCorrectionReason(db, stop, req.body.correctionReason);
      const before = stop.tags;
      const segments = [
        { ...segment, id: randomUUID(), end_at: new Date(splitTime).toISOString(), ...left, ...req.body.left },
        { ...segment, id: randomUUID(), start_at: new Date(splitTime).toISOString(), ...right, ...req.body.right },
      ];
      const operationId = req.body.operationId || randomUUID();
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM tag_segments WHERE id=?').run(segment.id);
        for (const item of segments) {
          db.prepare(`INSERT INTO tag_segments
            (id,stop_id,start_at,end_at,reason_code,sub_reason_code,taxonomy_version,part_number,comment,created_by,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
            item.id, stop.id, item.start_at, item.end_at, item.reasonCode ?? item.reason_code,
            item.subReasonCode ?? item.sub_reason_code, item.version ?? item.taxonomy_version,
            item.partNumber ?? item.part_number ?? null, item.comment ?? null,
            req.user.id, new Date().toISOString(),
          );
        }
        db.prepare('UPDATE stops SET version=version+1 WHERE id=?').run(stop.id);
        recordAudit(db, { operationId, entityType: 'stop', entityId: stop.id, action: 'tag.split', actor: req.user,
          reason: signedOff ? req.body.correctionReason : req.body.note, before, after: segments });
      });
      tx();
      res.json({ stop: currentStop(db, stop.id) });
    } catch (error) { next(error); }
  });

  app.post('/api/merge', supervisorOnly, (req, res, next) => {
    try {
      const ids = [...new Set(req.body.stopIds ?? [])];
      if (ids.length !== 2) throw new HttpError(400, 'Select exactly two stops to merge.');
      const selected = ids.map((id) => currentStop(db, id)).sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
      if (selected[0].machine_id !== selected[1].machine_id || !selected[0].end_at || selected[0].end_at !== selected[1].start_at) {
        throw new HttpError(400, 'Stops must be exactly adjacent and belong to the same machine.');
      }
      for (const stop of selected) {
        if (Number(req.body.expectedVersions?.[stop.id]) !== stop.version) throw new HttpError(409, `${stop.id} changed; refresh before merging.`);
      }
      const signedOff = selected.some((stop) => requireCorrectionReason(db, stop, req.body.correctionReason));
      const groupId = randomUUID();
      const operationId = req.body.operationId || randomUUID();
      const tx = db.transaction(() => {
        db.prepare('INSERT INTO stop_groups (id,created_by,created_at) VALUES (?,?,?)').run(groupId, req.user.id, new Date().toISOString());
        const member = db.prepare('INSERT INTO group_members (group_id,stop_id) VALUES (?,?)');
        for (const stop of selected) member.run(groupId, stop.id);
        recordAudit(db, { operationId, entityType: 'stop-group', entityId: groupId, action: 'stops.merged', actor: req.user,
          reason: signedOff ? req.body.correctionReason : req.body.note, before: selected.map((stop) => stop.id), after: { groupId, stopIds: ids } });
      });
      tx();
      res.json({ groupId, stops: ids.map((id) => currentStop(db, id)) });
    } catch (error) { next(error); }
  });

  app.get('/api/reports/:date/:shift', managerOrSupervisor, (req, res, next) => {
    try { res.json(createShiftReport(db, req.params.date, req.params.shift)); }
    catch (error) { next(new HttpError(400, error.message)); }
  });

  app.post('/api/signoffs', supervisorOnly, (req, res, next) => {
    try {
      const { date, shift } = req.body;
      const report = createShiftReport(db, date, shift);
      if (report.signedOff) throw new HttpError(409, 'This shift is already signed off.');
      const snapshot = { ...report, capturedAt: new Date().toISOString() };
      const snapshotJson = canonicalJson(snapshot);
      const snapshotHash = createHash('sha256').update(snapshotJson).digest('hex');
      const signoffId = randomUUID();
      const operationId = req.body.operationId || randomUUID();
      const tx = db.transaction(() => {
        db.prepare(`INSERT INTO shift_signoffs (id,work_date,shift,snapshot_json,snapshot_hash,actor_id,signed_at)
          VALUES (?,?,?,?,?,?,?)`).run(signoffId, date, shift, snapshotJson, snapshotHash, req.user.id, snapshot.capturedAt);
        recordAudit(db, { operationId, entityType: 'shift-signoff', entityId: signoffId, action: 'shift.signed-off', actor: req.user,
          after: { date, shift, snapshotHash } });
      });
      tx();
      res.status(201).json({ id: signoffId, snapshotHash, signedAt: snapshot.capturedAt, snapshot });
    } catch (error) { next(error); }
  });

  app.get('/api/audit', managerOrSupervisor, (req, res) => {
    const events = db.prepare(`SELECT a.*,u.name AS actor_name,u.role AS actor_role
      FROM audit_events a JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 200`).all();
    res.json(events.map((event) => ({
      ...event,
      before: event.before_json ? JSON.parse(event.before_json) : null,
      after: event.after_json ? JSON.parse(event.after_json) : null,
    })));
  });

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    res.status(status).json({ error: status === 500 ? 'Unexpected server error.' : error.message, details: error.details });
  });
  return app;
}