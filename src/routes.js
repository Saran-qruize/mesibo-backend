import express from 'express';
import { userAddRaw, userDeleteRaw, usersGetRaw } from './mesiboClient.js';
import {
  deleteUserByUidOrAddress,
  getUserByUidOrAddress,
  listUsers,
  syncUserFromMesibo
} from './users.js';

const router = express.Router();
// Enable userget logging by default; set USERGET_LOG=false to turn off
const usergetLog = process.env.USERGET_LOG === 'false' ? false : true;

function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_API_KEY;
  if (!expected) return next();
  const received = req.headers['x-api-key'];
  if (received !== expected) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

router.post('/useradd', async (req, res) => {
  try {
    const { op, token, user } = req.body || {};
    if (op !== 'useradd') {
      return res.status(400).json({ error: 'op must be useradd' });
    }
    if (!user?.address) {
      return res.status(400).json({ error: 'user.address is required' });
    }
    const data = await userAddRaw({ op, token, user });

    let localUser = null;
    if (data?.user?.uid) {
      localUser = await syncUserFromMesibo({
        address: user.address || user.addr,
        name: user.name,
        mesiboUserId: data.user.uid,
        mesiboToken: data.user.token
      });
    }

    return res.json({
      ...data,
      local_user: localUser
        ? {
            id: localUser.id,
            external_id: localUser.external_id,
            status: localUser.status,
            updated_at: localUser.updated_at
          }
        : null
    });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

router.get('/users', requireAdmin, async (req, res) => {
  try {
    const { limit, cursor, status } = req.query;
    const { rows, nextCursor } = await listUsers({
      limit: limit || 50,
      cursor,
      status: status || 'active'
    });
    res.set('X-Next-Cursor', nextCursor || '');
    return res.json({
      result: 'OK',
      op: 'users',
      users: rows
    });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

router.post('/usersget', requireAdmin, async (req, res) => {
  try {
    const { token, user, count } = req.body || {};
    const data = await usersGetRaw({ token, user, count });
    return res.json(data);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

// Public lookup by phone/external_id (no admin key required)
router.post('/userget', async (req, res) => {
  try {
    const phone = req.body?.phone || req.body?.address || req.body?.external_id;
    if (usergetLog) {
      console.info('[userget] incoming', {
        path: req.originalUrl,
        method: req.method,
        headers: {
          'content-type': req.headers['content-type']
        },
        phone,
        body: req.body
      });
    }
    if (!phone) {
      return res.status(400).json({ error: 'phone is required' });
    }
    const user = await getUserByUidOrAddress({ address: phone });
    if (!user) {
      if (usergetLog) {
        console.warn('[userget] user not found', { phone });
      }
      return res.status(404).json({ error: 'user not found' });
    }
    if (usergetLog) {
      console.info('[userget] found user', {
        phone,
        id: user.id,
        external_id: user.external_id,
        mesibo_user_id: user.mesibo_user_id
      });
    }
    return res.json({
      result: 'OK',
      op: 'users',
      users: user
    });
  } catch (e) {
    if (usergetLog) {
      console.error('[userget] error', e);
    }
    return res.status(400).json({ error: e.message });
  }
});

router.post('/userdel', requireAdmin, async (req, res) => {
  try {
    const { op, token, user } = req.body || {};
    if (op !== 'userdel') {
      return res.status(400).json({ error: 'op must be userdel' });
    }
    if (!user?.uid && !user?.address && !user?.addr) {
      return res.status(400).json({ error: 'user.uid or user.address is required' });
    }

    let resolvedUser = { ...user };
    if (!resolvedUser.uid && (resolvedUser.address || resolvedUser.addr)) {
      const existing = await getUserByUidOrAddress({
        address: resolvedUser.address || resolvedUser.addr
      });
      if (!existing?.mesibo_user_id) {
        return res.status(404).json({ error: 'user not found locally' });
      }
      resolvedUser.uid = existing.mesibo_user_id;
      resolvedUser.address = resolvedUser.address || resolvedUser.addr || existing.external_id;
    }

    const data = await userDeleteRaw({ token, user: resolvedUser });

    let localUser = null;
    try {
      localUser = await deleteUserByUidOrAddress({
        uid: resolvedUser.uid,
        address: resolvedUser.address || resolvedUser.addr,
        actor: 'admin'
      });
    } catch (dbErr) {
      // Log-only in real app; return both Mesibo result and DB error
      return res.status(200).json({
        ...data,
        local_user: null,
        db_error: dbErr.message
      });
    }

    return res.json({
      ...data,
      local_user: localUser
        ? {
            id: localUser.id,
            external_id: localUser.external_id,
            status: localUser.status,
            updated_at: localUser.updated_at
          }
        : null
    });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

export default router;

