import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App.jsx'

// React Query client — aggressive caching to minimize redundant API calls.
// staleTime: data is considered fresh for 60s, no refetch on window focus within that window.
// gcTime: keep unused data in memory for 5 minutes before garbage collecting.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,        // 60 seconds — don't refetch if data is fresh
      gcTime: 5 * 60 * 1000,       // 5 minutes — keep in memory after unmount
      retry: 1,                     // Only retry once on failure
      refetchOnWindowFocus: false,  // Don't refetch just because user switched tabs
    },
  },
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
