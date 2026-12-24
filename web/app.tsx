import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { whenUnauthorized } from '@/lib/api.ts'
import { queryClient, stateQuery } from '@/lib/queries.ts'
import { router } from '@/router.tsx'
import '@/styles.css'

whenUnauthorized(() => {
  void queryClient.fetchQuery({ ...stateQuery, staleTime: 0 }).then(() => router.invalidate())
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
