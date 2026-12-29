import api from './api';
import { saleTimes } from '../utils/flashSale';

const path = id => '/wishlist/' + encodeURIComponent(id);
export const wishlistService = {
  async list(signal) { return saleTimes((await api.get('/wishlist', { signal })).data); },
  async add(id, signal) { return saleTimes((await api.put(path(id), undefined, { signal })).data); },
  async remove(id, signal) { return saleTimes((await api.delete(path(id), { signal })).data); },
};
