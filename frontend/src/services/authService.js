import api from './api';

export const authService = {
  login: async (email, password, device_id, device_name) => {
    const response = await api.post('/auth/login', { email, password, device_id, device_name });
    if (response.data.token) {
      localStorage.setItem('token', response.data.token);
    }
    return response.data;
  },
  
  logout: async () => {
    localStorage.removeItem('token');
    return { success: true };
  },
  
  getMe: async () => {
    const response = await api.get('/auth/me');
    return response.data;
  },
  
  updateProfile: async (userData) => {
    const response = await api.put('/auth/profile', userData);
    return response.data;
  },
};
