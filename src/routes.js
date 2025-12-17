import express from 'express';
import { userAddRaw, usersGetRaw } from './mesiboClient.js';
import { listUsers, syncUserFromMesibo } from './users.js';

const router = express.Router();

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

export default router;

