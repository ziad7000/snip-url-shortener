import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider, WarmupSplash } from "./components/ui";
import { AuthProvider } from "./features/auth/AuthContext";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { AppRouter } from "./app/router";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error && typeof error === "object" && "status" in error) {
          const status = (error as { status: number }).status;
          if (status >= 400 && status < 500) return false;
        }
        return failureCount < 1;
      },
    },
  },
});

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <WarmupSplash />
            <AppRouter />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
