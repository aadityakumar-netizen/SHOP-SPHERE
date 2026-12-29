import api from './api';

const get = async (path, params, signal) => (await api.get(path, { params, signal })).data;
const own = id => '/kits/mine/' + encodeURIComponent(id);
export const kitService = {
  publicList: (page, signal) => get('/kits/public', { page }, signal),
  mine: (page, signal) => get('/kits/mine', { page }, signal),
  shared: (id, signal) => get('/kits/public/' + encodeURIComponent(id), {}, signal),
  get: (id, signal) => get(own(id), {}, signal),
  save: async (values, id) => (id ? await api.patch(own(id), values) : await api.post('/kits', values)).data.kit,
  remove: async id => (await api.delete(own(id))).data,
};
