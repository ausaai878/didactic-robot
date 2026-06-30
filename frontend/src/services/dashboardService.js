import api from './api';

export const dashboardService = {
  getSchedule: async () => {
    // This would typically come from live classes API
    const response = await api.get('/live-classes/my-classes');
    return {
      currentWeek: [
        { day: 'Mon', date: 12, active: false },
        { day: 'Tue', date: 13, active: false },
        { day: 'Wed', date: 14, active: true },
        { day: 'Thu', date: 15, active: false },
        { day: 'Fri', date: 16, active: false },
        { day: 'Sat', date: 17, active: false },
        { day: 'Sun', date: 18, active: false },
      ],
      events: response.data.classes || [],
    };
  },
  
  getAssignments: async () => {
    const response = await api.get('/assignments/my-assignments');
    return response.data.assignments;
  },
  
  getAnnouncements: async () => {
    // Mock for now - would be real API endpoint
    return [
      {
        id: 1,
        priority: true,
        title: 'Schedule Change for Spanish Test',
        message: 'The final assessment has been moved to Friday, 10:00 AM...',
      },
      {
        id: 2,
        priority: false,
        title: 'New Learning Resources',
        message: 'New language learning materials are now available...',
        time: '2h ago',
      },
    ];
  },
  
  getMessages: async () => {
    // Mock for now - would be real API endpoint
    return [
      {
        id: 1,
        name: 'Thomas Chen',
        message: 'Did you manage to fix the bug in the...',
        time: '10:24 AM',
        unread: true,
      },
      {
        id: 2,
        name: 'Janice Wong',
        message: 'Your essay on Spanish culture was ex...',
        time: 'Yesterday',
        unread: false,
      },
    ];
  },
};
