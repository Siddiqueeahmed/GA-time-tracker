import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import GATimeTracker from './GATimeTracker';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <GATimeTracker />
    </QueryClientProvider>
  </StrictMode>
);
