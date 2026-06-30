import axios from 'axios';

const API_URL = '/api/study-materials';

export const studyMaterialService = {
  getMaterialsByBatch: async (batchId, category = null) => {
    const params = category ? { category } : {};
    const response = await axios.get(`${API_URL}/batch/${batchId}`, { params });
    return response.data;
  },

  uploadMaterial: async (formData) => {
    const response = await axios.post(API_URL, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data;
  },

  deleteMaterial: async (materialId) => {
    const response = await axios.delete(`${API_URL}/${materialId}`);
    return response.data;
  },

  downloadMaterial: async (materialId) => {
    // Files are served from /uploads/:filename
    // This function is kept for compatibility but may not be used
    console.warn('downloadMaterial endpoint may not exist. Use file_url from material response instead.');
  }
};

export default studyMaterialService;
