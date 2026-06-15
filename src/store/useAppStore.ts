import { create } from "zustand";

export interface ScanProgress {
    folder_path: string;
    total_files: number;
    processed_files: number;
    current_file: string;
    status: string;
}

interface AppState {
    activeTab: "dashboard" | "people" | "timeline" | "search" | "duplicates" | "settings";
    selectedPersonId: number | null;
    selectedPersonName: string | null;
    scanProgress: ScanProgress | null;
    refreshTrigger: number;
    setActiveTab: (tab: "dashboard" | "people" | "timeline" | "search" | "duplicates" | "settings") => void;
    setScanProgress: (progress: ScanProgress | null) => void;
    selectPerson: (id: number | null, name: string | null) => void;
    triggerRefresh: () => void;
}

export const useAppStore = create<AppState>((set) => ({
    activeTab: "dashboard",
    selectedPersonId: null,
    selectedPersonName: null,
    scanProgress: null,
    refreshTrigger: 0,
    
    setActiveTab: (tab) => set({ activeTab: tab }),
    setScanProgress: (progress) => set({ scanProgress: progress }),
    
    selectPerson: (id, name) => set({ 
        selectedPersonId: id, 
        selectedPersonName: name, 
        activeTab: id !== null ? "timeline" : "people" 
    }),
    
    triggerRefresh: () => set((state) => ({ refreshTrigger: state.refreshTrigger + 1 })),
}));
