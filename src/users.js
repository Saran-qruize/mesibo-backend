import db from './db.js';
import { createMesiboUser, disableMesiboUser, generateMesiboToken } from './mesiboClient.js';

async function ensureMesiboIdentity(externalId, fullName) {
  const { uid, token } = await createMesiboUser({
    address: externalId,
    appId: process.env.MESIBO_APP_ID
  });
  return { uid, token, fullName };
}

export async function loginOrCreateUser({ phone, name }) {
  if (!phone) throw new Error('phone is required');
  const externalId = phone;
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM users WHERE external_id = ? FOR UPDATE',
      [externalId]
    );

    let user = rows[0];
    if (!user) {
      const { uid, token } = await ensureMesiboIdentity(externalId, name);
      const [result] = await conn.query(
        `INSERT INTO users (external_id, phone, full_name, status, mesibo_user_id, mesibo_token)
         VALUES (?, ?, ?, 'active', ?, ?)`,
        [externalId, phone, name || '', uid, token]
      );
      user = {
        id: result.insertId,
        external_id: externalId,
        phone,
        full_name: name || '',
        status: 'active',
        mesibo_user_id: uid,
        mesibo_token: token
      };
    } else if (user.status === 'disabled') {
      await conn.query('UPDATE users SET status = "active" WHERE id = ?', [user.id]);
      user.status = 'active';
    }

    const { token } = await generateMesiboToken({ uid: user.mesibo_user_id });
    await conn.query(
      'UPDATE users SET mesibo_token = ?, version = version + 1 WHERE id = ?',
      [token, user.id]
    );
    await conn.commit();

    return { user, mesiboToken: token };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function listActiveUsers({ limit = 50, cursor }) {
  const params = [];
  let sql = 'SELECT * FROM users WHERE status = "active"';
  if (cursor) {
    sql += ' AND updated_at < ?';
    params.push(new Date(cursor));
  }
  sql += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(Number(limit));

  const [rows] = await db.query(sql, params);
  const nextCursor = rows.length ? rows[rows.length - 1].updated_at.toISOString() : null;
  return { rows, nextCursor };
}

export async function listUsers({ limit = 50, cursor, status = 'active' }) {
  const params = [];
  let sql = 'SELECT * FROM users';
  if (status && status !== 'all') {
    sql += ' WHERE status = ?';
    params.push(status);
    if (cursor) {
      sql += ' AND updated_at < ?';
      params.push(new Date(cursor));
    }
  } else if (cursor) {
    sql += ' WHERE updated_at < ?';
    params.push(new Date(cursor));
  }

  sql += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(Number(limit));

  const [rows] = await db.query(sql, params);
  const nextCursor = rows.length ? rows[rows.length - 1].updated_at.toISOString() : null;
  return { rows, nextCursor };
}

export async function getUserByUidOrAddress({ uid, address }) {
  if (!uid && !address) throw new Error('uid or address is required');
  const sql = uid
    ? 'SELECT * FROM users WHERE mesibo_user_id = ? LIMIT 1'
    : 'SELECT * FROM users WHERE external_id = ? LIMIT 1';
  const [rows] = await db.query(sql, [uid || address]);
  return rows[0] || null;
}

export async function createUser({ phone, name }) {
  return loginOrCreateUser({ phone, name });
}

export async function deleteUser(externalId, actor = 'admin') {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT * FROM users WHERE external_id = ? FOR UPDATE',
      [externalId]
    );
    const user = rows[0];
    if (!user) {
      await conn.commit();
      return null;
    }

    await conn.query('UPDATE users SET status = "disabled" WHERE id = ?', [user.id]);
    if (user.mesibo_user_id) {
      await disableMesiboUser({ uid: user.mesibo_user_id });
    }
    await conn.query(
      'INSERT INTO audit_logs (actor, action, user_id, payload) VALUES (?, ?, ?, ?)',
      [actor, 'user_disabled', user.id, JSON.stringify({ externalId })]
    );
    await conn.commit();
    return user;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function deleteUserByUidOrAddress({ uid, address, actor = 'admin' }) {
  if (!uid && !address) throw new Error('uid or address is required');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      uid
        ? 'SELECT * FROM users WHERE mesibo_user_id = ? FOR UPDATE'
        : 'SELECT * FROM users WHERE external_id = ? FOR UPDATE',
      [uid || address]
    );
    const user = rows[0];
    if (!user) {
      await conn.commit();
      return null;
    }

    await conn.query('UPDATE users SET status = "disabled" WHERE id = ?', [user.id]);
    await conn.query(
      'INSERT INTO audit_logs (actor, action, user_id, payload) VALUES (?, ?, ?, ?)',
      [actor, 'user_disabled', user.id, JSON.stringify({ uid, address })]
    );
    await conn.commit();
    return user;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function syncUserFromMesibo({ address, name, mesiboUserId, mesiboToken }) {
  if (!address) throw new Error('address is required to sync user');
  const externalId = address;
  const phone = /^\d+$/.test(address) ? address : null;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO users (external_id, phone, full_name, status, mesibo_user_id, mesibo_token)
       VALUES (?, ?, ?, 'active', ?, ?)
       ON DUPLICATE KEY UPDATE
         phone = VALUES(phone),
         full_name = VALUES(full_name),
         status = 'active',
         mesibo_user_id = VALUES(mesibo_user_id),
         mesibo_token = VALUES(mesibo_token),
         version = version + 1`,
      [externalId, phone, name || '', mesiboUserId || null, mesiboToken || null]
    );
    const [rows] = await conn.query('SELECT * FROM users WHERE external_id = ?', [externalId]);
    await conn.commit();
    return rows[0] || null;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

