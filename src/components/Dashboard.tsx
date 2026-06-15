
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    Folder, 
    Image, 
    Smile, 
    User, 
    HelpCircle, 
    Copy,
    ArrowRight,
    ScanLine,
    GitMerge
} from "lucide-react";

interface DashboardStats {
    total_folders: number;
    total_images: number;
    total_faces: number;
    total_people: number;
    unidentified_faces: number;
    duplicate_groups: number;
}

export default function Dashboard() {
    const { refreshTrigger, setActiveTab } = useAppStore();

    // Fetch dashboard stats using TanStack Query
    const { data: stats, isLoading } = useQuery<DashboardStats>({
        queryKey: ["dashboardStats", refreshTrigger],
        queryFn: () => invoke("get_dashboard_stats"),
    });

    const statCards = [
        { 
            title: "Indexed Folders", 
            value: stats?.total_folders ?? 0, 
            icon: Folder, 
            color: "text-blue-400 bg-blue-500/10 border-blue-500/20" 
        },
        { 
            title: "Scanned Photos", 
            value: stats?.total_images ?? 0, 
            icon: Image, 
            color: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20" 
        },
        { 
            title: "Detected Faces", 
            value: stats?.total_faces ?? 0, 
            icon: Smile, 
            color: "text-green-400 bg-green-500/10 border-green-500/20" 
        },
        { 
            title: "Unique Persons", 
            value: stats?.total_people ?? 0, 
            icon: User, 
            color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" 
        },
        { 
            title: "Unidentified Faces", 
            value: stats?.unidentified_faces ?? 0, 
            icon: HelpCircle, 
            color: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20" 
        },
        { 
            title: "Duplicate Groups", 
            value: stats?.duplicate_groups ?? 0, 
            icon: Copy, 
            color: "text-red-400 bg-red-500/10 border-red-500/20" 
        },
    ];

    if (isLoading) {
        return (
            <div className="flex-1 bg-slate-950 p-8 flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-400 text-sm font-medium">Gathering statistics...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 bg-slate-950 p-8 overflow-y-auto">
            {/* Header */}
            <header className="mb-8">
                <h2 className="text-3xl font-bold text-slate-100 tracking-tight">Library Overview</h2>
                <p className="text-slate-400 mt-1 text-sm">Real-time statistics of your indexed photo library and AI detections.</p>
            </header>

            {/* Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-10">
                {statCards.map((card, i) => {
                    const Icon = card.icon;
                    return (
                        <div 
                            key={i} 
                            className="glass-panel glass-panel-hover p-6 rounded-2xl flex items-center justify-between"
                        >
                            <div className="space-y-1">
                                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{card.title}</span>
                                <h3 className="text-3xl font-bold text-slate-100 tabular-nums">{card.value}</h3>
                            </div>
                            <div className={`p-4 rounded-xl border ${card.color}`}>
                                <Icon className="w-6 h-6" />
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Quick Actions & Spotlight */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Face recognition pipeline detail */}
                <div className="glass-panel p-6 rounded-2xl flex flex-col justify-between">
                    <div>
                        <h4 className="text-lg font-bold text-slate-200 mb-2 flex items-center gap-2">
                            <ScanLine className="w-5 h-5 text-green-500" />
                            Local Face Recognition
                        </h4>
                        <p className="text-sm text-slate-400 leading-relaxed mb-4">
                            Your photos are scanned entirely offline using high-performance deep learning models. 
                            Face detection is powered by a YOLOv8-face neural network, and facial feature embeddings are extracted via a MobileFaceNet model.
                        </p>
                        <div className="space-y-2 text-xs text-slate-400 bg-slate-900/50 p-4 rounded-xl border border-slate-800">
                            <div className="flex justify-between">
                                <span className="font-medium">Detection Model:</span>
                                <span className="text-slate-300">YOLOv8n-Face ONNX (640x640)</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="font-medium">Embedding Model:</span>
                                <span className="text-slate-300">MobileFaceNet ONNX (112x112)</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="font-medium">Clustering Algorithm:</span>
                                <span className="text-slate-300">DBSCAN (Density-Based Spatial Clustering)</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="font-medium">Hardware Acceleration:</span>
                                <span className="text-green-500 font-semibold">ONNX Runtime (DirectX/Metal support)</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Quick actions panel */}
                <div className="glass-panel p-6 rounded-2xl flex flex-col justify-between">
                    <div>
                        <h4 className="text-lg font-bold text-slate-200 mb-4 flex items-center gap-2">
                            <GitMerge className="w-5 h-5 text-green-500" />
                            Quick Actions
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <button 
                                onClick={() => setActiveTab("settings")}
                                className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-left hover:border-green-500/50 hover:bg-slate-800/50 transition-all group cursor-pointer"
                            >
                                <h5 className="font-semibold text-sm text-slate-200 group-hover:text-green-500 transition-colors">Add Folder</h5>
                                <p className="text-xs text-slate-400 mt-1">Index and watch new directories.</p>
                            </button>

                            <button 
                                onClick={() => setActiveTab("people")}
                                className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-left hover:border-green-500/50 hover:bg-slate-800/50 transition-all group cursor-pointer"
                            >
                                <h5 className="font-semibold text-sm text-slate-200 group-hover:text-green-500 transition-colors">Manage People</h5>
                                <p className="text-xs text-slate-400 mt-1">Review named and unnamed groups.</p>
                            </button>

                            <button 
                                onClick={() => setActiveTab("duplicates")}
                                className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-left hover:border-green-500/50 hover:bg-slate-800/50 transition-all group cursor-pointer"
                            >
                                <h5 className="font-semibold text-sm text-slate-200 group-hover:text-green-500 transition-colors">Duplicates</h5>
                                <p className="text-xs text-slate-400 mt-1">Find exact duplicate photo files.</p>
                            </button>

                            <button 
                                onClick={() => setActiveTab("search")}
                                className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-left hover:border-green-500/50 hover:bg-slate-800/50 transition-all group cursor-pointer"
                            >
                                <h5 className="font-semibold text-sm text-slate-200 group-hover:text-green-500 transition-colors">Search</h5>
                                <p className="text-xs text-slate-400 mt-1">Filters photos by faces, dates, make.</p>
                            </button>
                        </div>
                    </div>

                    <button 
                        onClick={() => setActiveTab("people")}
                        className="mt-6 flex items-center justify-center gap-2 w-full py-3 bg-green-500 text-slate-950 font-bold rounded-xl hover:bg-green-400 transition-colors cursor-pointer"
                    >
                        Browse People Gallery
                        <ArrowRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}
