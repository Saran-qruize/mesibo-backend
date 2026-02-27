import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const defaultBase = 'https://api.mesibo.com/backend.php';
function normalizeBase(raw) {
  const base = raw || defaultBase;
  const trimmed = base.replace(/\/+$/, '');
  let url;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    return defaultBase;
  }
  if (url.hostname === 'app.mesibo.com') {
    url.hostname = 'api.mesibo.com';
  }
  const path = url.pathname;
  const isBackend = /backend\.php$/.test(path);
  const isApi = /api\.php$/.test(path);
  if (!isBackend && !isApi) {
    url.pathname = path.endsWith('/backend')
      ? `${path}.php`
      : path.endsWith('/api')
        ? `${path}.php`
        : '/backend.php';
  }
  return url.toString().replace(/\/+$/, '');
}

const normalizedBase = normalizeBase(process.env.MESIBO_API_BASE);

const DEFAULT_APP_ID = 'com.fivestar.messenger';
const DEFAULT_APP_PACKAGE = 'com.fivestar.messenger';

const api = axios.create({
  // Mesibo backend expects form-encoded payloads
  baseURL: normalizedBase,
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  timeout: 7000
});

function describeData(data, fallback) {
  if (!data) return fallback;
  if (typeof data === 'string') return data.slice(0, 500);
  try {
    return JSON.stringify(data);
  } catch {
    return fallback;
  }
}

async function postMesibo({ op, user, token }) {
  const appToken = token || process.env.MESIBO_APP_TOKEN;
  if (!appToken) {
    throw new Error('MESIBO_APP_TOKEN is required');
  }
  const params = new URLSearchParams();
  params.append('op', op);
  params.append('token', appToken);
  if (user) {
    params.append('user', JSON.stringify(user));
  }
  try {
    return await api.post('', params);
  } catch (err) {
    const status = err.response?.status;
    const detail = describeData(err.response?.data, err.message);
    const msg = detail || 'Mesibo request failed';
    throw new Error(status ? `${status}: ${msg}` : msg);
  }
}

function buildTokenPayload({ expireInSec, appId }) {
  const tokenPayload = {};
  const resolvedAppId = appId || process.env.MESIBO_APP_ID || DEFAULT_APP_ID;
  const appPackage = process.env.MESIBO_APP_PACKAGE || DEFAULT_APP_PACKAGE;

  // Mesibo useradd requires appid + package/bundle for token binding.
  if (appPackage || resolvedAppId) {
    tokenPayload.package = appPackage;
    tokenPayload.appid = resolvedAppId;
  }
  tokenPayload.v2 = true;
  tokenPayload.android = true;

  if (expireInSec) {
    tokenPayload.expiry = Math.max(1, Math.floor(expireInSec / 60));
  } else if (process.env.MESIBO_TOKEN_TTL_SEC) {
    tokenPayload.expiry = Math.max(
      1,
      Math.floor(parseInt(process.env.MESIBO_TOKEN_TTL_SEC, 10) / 60)
    );
  }

  return tokenPayload;
}

export async function createMesiboUser({ address, name, appId }) {
  const tokenPayload = buildTokenPayload({
    appId,
    expireInSec: process.env.MESIBO_TOKEN_TTL_SEC
  });

  const res = await postMesibo({
    op: 'useradd',
    user: {
      address,
      name: name || '',
      token: tokenPayload
    }
  });

  if (!res.data?.result) {
    throw new Error(res.data?.error || describeData(res.data, 'Mesibo user create failed'));
  }

  const uid = res.data?.user?.uid || res.data?.uid;
  const token = res.data?.user?.token || res.data?.token;
  return { uid, token, raw: res.data };
}

export async function disableMesiboUser({ uid }) {
  const res = await postMesibo({ op: 'userdel', user: { uid } });
  if (!res.data?.result) {
    throw new Error(res.data?.error || describeData(res.data, 'Mesibo user disable failed'));
  }
  return res.data;
}

export async function generateMesiboToken({ uid, expireInSec }) {
  const tokenPayload = buildTokenPayload({
    expireInSec: expireInSec || parseInt(process.env.MESIBO_TOKEN_TTL_SEC || '86400', 10)
  });

  const res = await postMesibo({
    op: 'useradd',
    user: {
      uid,
      token: tokenPayload
    }
  });

  const token = res.data?.user?.token || res.data?.token;
  if (!token) {
    throw new Error(res.data?.error || describeData(res.data, 'Mesibo token generation failed'));
  }
  return { token, raw: res.data };
}

export async function userAddRaw({ op, token, user }) {
  if (op !== 'useradd') {
    throw new Error('op must be useradd');
  }
  const appToken = token || process.env.MESIBO_APP_TOKEN;
  if (!appToken) {
    throw new Error('MESIBO_APP_TOKEN is required');
  }
  if (!user?.address && !user?.addr) {
    throw new Error('user.address is required');
  }

  const params = new URLSearchParams();
  const appendIfSet = (key, value) => {
    if (value === undefined || value === null || value === '') return;
    params.append(key, value);
  };
  const appendBool = (key, value) => {
    if (value === undefined || value === null) return;
    params.append(key, value ? 1 : 0);
  };

  params.append('op', 'useradd');
  params.append('token', appToken);
  appendIfSet('addr', user.address || user.addr);
  appendIfSet('name', user.name);
  appendBool('active', user.active);

  const t = user.token || {};
  appendIfSet('appid', t.appid);
  appendIfSet('expiry', t.expiry);
  appendIfSet('autorefresh', t.autorefresh);
  appendIfSet('device', t.device);
  appendIfSet('linkto', t.linkto);
  appendBool('v2', t.v2);
  appendBool('android', t.android);
  appendBool('ios', t.ios);
  appendBool('javascript', t.javascript);
  appendBool('python', t.python);
  appendBool('cpp', t.cpp);
  appendIfSet('url', t.url);
  appendIfSet('package', t.package);
  appendIfSet('bundle', t.bundle);

  // Preserve any additional user fields (profile/permissions/contacts) for Mesibo.
  appendIfSet('user', JSON.stringify(user));

  const res = await api.post('', params);
  const data = res?.data ?? res;
  if (!data?.result) {
    throw new Error(data?.error || describeData(data, 'Mesibo useradd failed'));
  }
  return data;
}

export async function usersGetRaw({ token, user, count }) {
  const appToken = token || process.env.MESIBO_APP_TOKEN;
  if (!appToken) {
    throw new Error('MESIBO_APP_TOKEN is required');
  }
  const params = new URLSearchParams();
  params.append('op', 'usersget');
  params.append('token', appToken);
  if (count !== undefined) {
    params.append('count', String(count));
  }
  if (user) {
    params.append('user', JSON.stringify(user));
  }

  const res = await api.post('', params);
  const data = res?.data ?? res;
  if (!data?.result) {
    throw new Error(data?.error || describeData(data, 'Mesibo usersget failed'));
  }
  return data;
}

export async function userDeleteRaw({ token, user }) {
  const appToken = token || process.env.MESIBO_APP_TOKEN;
  if (!appToken) {
    throw new Error('MESIBO_APP_TOKEN is required');
  }
  if (!user?.uid && !user?.address && !user?.addr) {
    throw new Error('user.uid or user.address is required');
  }
  const params = new URLSearchParams();
  const appendIfSet = (key, value) => {
    if (value === undefined || value === null || value === '') return;
    params.append(key, value);
  };
  params.append('op', 'userdel');
  params.append('token', appToken);
  appendIfSet('uid', user.uid);
  appendIfSet('address', user.address || user.addr);
  appendIfSet('addr', user.address || user.addr);
  if (user.linked !== undefined) {
    params.append('linked', user.linked ? 1 : 0);
  }
  // Also send the user payload for forward compatibility.
  appendIfSet('user', JSON.stringify(user));

  const res = await api.post('', params);
  const data = res?.data ?? res;
  if (!data?.result) {
    throw new Error(data?.error || describeData(data, 'Mesibo userdel failed'));
  }
  return data;
}

