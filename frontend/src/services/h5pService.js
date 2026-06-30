import api from './api';

const API_URL = '/h5p';

export const h5pService = {
  getContentByCourse: async (courseId) => {
    const response = await api.get(`${API_URL}/course/${courseId}`);
    return response.data;
  },

  getContent: async (contentId) => {
    const response = await api.get(`${API_URL}/${contentId}`);
    return response.data;
  },

  createContent: async (payload) => {
    const response = await api.post(`${API_URL}/`, payload);
    return response.data;
  },

  deleteContent: async (contentId) => {
    const response = await api.delete(`${API_URL}/${contentId}`);
    return response.data;
  },

  trackCompletion: async (contentId, score, maxScore, timeSpent, resultData) => {
    const response = await api.post(`${API_URL}/${contentId}/submit`, {
      score,
      max_score: maxScore,
      time_spent: timeSpent,
      result_data: resultData
    });
    return response.data;
  },

  getProgress: async (courseId) => {
    const response = await api.get(`${API_URL}/progress/${courseId}`);
    return response.data;
  }
};

export default h5pService;
