import { useAppStore } from "../store/useAppStore";
import { 
    LayoutGrid, 
    Users, 
    Search, 
    Copy, 
    Settings, 
    Loader2,
    Activity
} from "lucide-react";

export default function Sidebar() {
    const { activeTab, setActiveTab, scanProgress } = useAppStore();

    const navItems = [
        { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
        { id: "people", label: "People Gallery", icon: Users },
        { id: "search", label: "Advanced Search", icon: Search },
        { id: "duplicates", label: "Duplicates Manager", icon: Copy },
        { id: "settings", label: "Settings & Folders", icon: Settings },
    ] as const;

    const isScanning = scanProgress && scanProgress.status === "Scanning";
    const percent = isScanning && scanProgress.total_files > 0
        ? Math.round((scanProgress.processed_files / scanProgress.total_files) * 100)
        : 0;

    return (
        <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col h-full z-10">
            {/* Logo area */}
            <div className="p-6 border-b border-slate-800 flex items-center gap-3">
                <div className="bg-green-500/10 p-2 rounded-lg text-green-500 border border-green-500/20">
                    <Activity className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                    <h1 className="font-bold text-lg text-slate-100 tracking-wide">FRS Organizer</h1>
                    <p className="text-xs text-slate-400">Offline AI Photo Engine</p>
                </div>
            </div>

            {/* Navigation links */}
            <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id || (item.id === "people" && activeTab === "timeline");
                    return (
                        <button
                            key={item.id}
                            onClick={() => setActiveTab(item.id)}
                            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer ${
                                isActive 
                                    ? "bg-green-500 text-slate-950 font-semibold shadow-lg shadow-green-500/10" 
                                    : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                            }`}
                        >
                            <Icon className={`w-5 h-5 ${isActive ? "stroke-[2.5px]" : ""}`} />
                            {item.label}
                        </button>
                    );
                })}
            </nav>

            {/* Scan Progress Widget */}
            {isScanning && (
                <div className="p-4 mx-4 mb-6 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col gap-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-green-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Scanning Library...</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate" title={scanProgress.current_file}>
                        {scanProgress.current_file}
                    </div>
                    <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div 
                            className="bg-green-500 h-1.5 transition-all duration-300"
                            style={{ width: `${percent}%` }}
                        ></div>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500 font-medium">
                        <span>{scanProgress.processed_files} / {scanProgress.total_files} files</span>
                        <span>{percent}%</span>
                    </div>
                </div>
            )}
        </aside>
    );
}
