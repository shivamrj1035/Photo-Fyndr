import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useAppStore, ScanProgress } from "./store/useAppStore";

// Import components
import Sidebar from "./components/Sidebar";
import Dashboard from "./components/Dashboard";
import PeopleGallery from "./components/PeopleGallery";
import PersonTimeline from "./components/PersonTimeline";
import SearchPanel from "./components/SearchPanel";
import DuplicateManager from "./components/DuplicateManager";
import SettingsPanel from "./components/SettingsPanel";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

function AppContent() {
  const { activeTab, setScanProgress, triggerRefresh } = useAppStore();

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;

    // Listen to Tauri backend event 'scan-progress'
    const setupListener = async () => {
      try {
        const unlisten = await listen<ScanProgress>("scan-progress", (event) => {
          const progress = event.payload;
          setScanProgress(progress);

          // If a scan completes, trigger a UI refresh of data
          if (progress.status === "Completed") {
            triggerRefresh();
            // Automatically clear progress widget after 3 seconds
            setTimeout(() => {
              setScanProgress(null);
            }, 3000);
          }
        });
        unlistenFn = unlisten;
      } catch (e) {
        console.error("Failed to setup tauri event listener: ", e);
      }
    };

    setupListener();

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [setScanProgress, triggerRefresh]);

  // Render view based on active navigation tab
  const renderActiveView = () => {
    switch (activeTab) {
      case "dashboard":
        return <Dashboard />;
      case "people":
        return <PeopleGallery />;
      case "timeline":
        return <PersonTimeline />;
      case "search":
        return <SearchPanel />;
      case "duplicates":
        return <DuplicateManager />;
      case "settings":
        return <SettingsPanel />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Navigation Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 relative h-full">
        {renderActiveView()}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
    </QueryClientProvider>
  );
}
