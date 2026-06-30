import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useAuthStore = create(
  persist(
    (set) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      _hasHydrated: false,
      setHydrated: (state) => set({ _hasHydrated: state }),
      login: (user, token) => {
        localStorage.setItem('token', token);
        set({ user, token, isAuthenticated: true });
      },
      logout: () => {
        localStorage.removeItem('token');
        set({ user: null, token: null, isAuthenticated: false });
      },
      updateUser: (userData) => {
        set((state) => ({
          user: state.user ? { ...state.user, ...userData } : null
        }));
      },
      refreshUser: async () => {
        try {
          const { api } = await import('../services/api');
          const res = await api.get('/auth/me');
          if (res.data?.user) {
            set({ user: res.data.user });
          }
        } catch (_) {}
      }
    }),
    {
      name: 'auth-storage',
      onRehydrateStorage: () => (state) => {
        state.setHydrated(true);
      },
    }
  )
);
