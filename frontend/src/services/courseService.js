import api from './api';

export const courseService = {
  getAllCourses: async (filters = {}) => {
    const params = new URLSearchParams(filters);
    const response = await api.get(`/courses?${params}`);
    return response.data.courses;
  },
  
  getMyCourses: async () => {
    const response = await api.get('/courses/my-courses');
    return response.data.courses;
  },
  
  getCourseById: async (id) => {
    const response = await api.get(`/courses/${id}`);
    return response.data.course;
  },
  
  enrollCourse: async (id) => {
    const response = await api.post(`/courses/${id}/enroll`);
    return response.data;
  },
  
  updateProgress: async (id, progress) => {
    const response = await api.put(`/courses/${id}/progress`, { progress });
    return response.data;
  },
};
