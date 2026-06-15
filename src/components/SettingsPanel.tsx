import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    Folder, 
    Plus, 
    Trash2, 
    Sliders, 
    Play, 
    Loader2, 
    XOctagon,
    Clock,
    Activity
} from "lucide-react";

interface FolderType {
    id: number;
    path: string;
    added_at: string;
    last_scanned_at: string | null;
    status: string;
}

export default function SettingsPanel() {
    const { refreshTrigger, triggerRefresh, scanProgress, setScanProgress } = useAppStore();
    const [epsThreshold, setEpsThreshold] = useState(0.55);
    const [clusteringStatus, setClusteringStatus] = useState<string | null>(null);
    const [clustering, setClustering] = useState(false);

    // Fetch folders
    const { data: folders = [], isLoading } = useQuery<FolderType[]>({
        queryKey: ["folders", refreshTrigger],
        queryFn: () => invoke("get_folders"),
    });

    // Add folder mutation
    const addFolderMutation = useMutation({
        mutationFn: (path: string) => invoke("add_folder", { path }),
        onSuccess: () => {
            triggerRefresh();
        },
        onError: (err) => {
            alert(err.toString());
        }
    });

    // Remove folder mutation
    const removeFolderMutation = useMutation({
        mutationFn: (id: number) => invoke("remove_folder", { id }),
        onSuccess: () => {
            triggerRefresh();
        }
    });

    // Handlers
    const handleAddFolder = async () => {
        try {
            const folder = await invoke<string | null>("select_directory");
            if (folder) {
                addFolderMutation.mutate(folder);
            }
        } catch (e) {
            alert(`Failed to open folder dialog: ${e}`);
        }
    };

    const handleRemoveFolder = (id: number) => {
        const confirmDelete = window.confirm(
            "Are you sure you want to stop watching and delete this folder from the index? This removes all face associations for photos in this folder."
        );
        if (confirmDelete) {
            removeFolderMutation.mutate(id);
        }
    };

    const handleCancelScan = async () => {
        try {
            await invoke("cancel_scan");
            setScanProgress(null);
        } catch (e) {
            alert(`Failed to cancel scan: ${e}`);
        }
    };

    const handleRunClustering = async () => {
        setClustering(true);
        setClusteringStatus("Running DBSCAN clustering...");
        try {
            const result = await invoke<string>("run_clustering_manually", { eps: epsThreshold });
            setClusteringStatus(result);
            triggerRefresh();
        } catch (e: any) {
            setClusteringStatus(`Clustering failed: ${e}`);
        } finally {
            setClustering(false);
        }
    };

    const isScanning = scanProgress && scanProgress.status === "Scanning";
    const percent = isScanning && scanProgress.total_files > 0
        ? Math.round((scanProgress.processed_files / scanProgress.total_files) * 100)
        : 0;

    return (
        <div className="flex-1 bg-slate-950 p-8 overflow-y-auto flex flex-col gap-8">
            {/* Header */}
            <header>
                <h2 className="text-3xl font-bold text-slate-100 tracking-tight">Settings</h2>
                <p className="text-slate-400 mt-1 text-sm">Manage scanned directories, folder watches, and face clustering sensitivity.</p>
            </header>

            {/* Folder list section */}
            <section className="glass-panel p-6 rounded-2xl space-y-6">
                <div className="flex justify-between items-center">
                    <div>
                        <h3 className="font-bold text-slate-100 text-lg flex items-center gap-2">
                            <Folder className="w-5 h-5 text-green-500" />
                            Source Folders
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">Directories currently scanned and monitored in real-time.</p>
                    </div>
                    <button
                        onClick={handleAddFolder}
                        disabled={addFolderMutation.isPending}
                        className="flex items-center gap-1.5 bg-green-500 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-sm hover:bg-green-400 disabled:opacity-50 transition-all shadow-lg shadow-green-500/10 cursor-pointer"
                    >
                        <Plus className="w-4 h-4 stroke-[3px]" />
                        Add Folder
                    </button>
                </div>

                {isLoading ? (
                    <div className="py-8 text-center text-slate-500 text-sm">Loading folders...</div>
                ) : folders.length === 0 ? (
                    <div className="border border-dashed border-slate-800 rounded-xl p-8 text-center text-slate-500 text-xs">
                        No folders indexed yet. Click "Add Folder" above to begin.
                    </div>
                ) : (
                    <div className="space-y-3">
                        {folders.map((folder) => {
                            const lastScanned = folder.last_scanned_at 
                                ? new Date(folder.last_scanned_at).toLocaleString()
                                : "Never";
                            const isFolderScanning = folder.status === "scanning";

                            return (
                                <div 
                                    key={folder.id} 
                                    className="bg-slate-900 border border-slate-800/80 rounded-xl p-4 flex items-center justify-between gap-4 group"
                                >
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <h4 className="font-bold text-sm text-slate-200 truncate" title={folder.path}>
                                            {folder.path}
                                        </h4>
                                        <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-[10px] text-slate-400 font-medium">
                                            <span className="flex items-center gap-1">
                                                <Clock className="w-3.5 h-3.5 text-slate-500" />
                                                Last scan: {lastScanned}
                                            </span>
                                            {isFolderScanning && (
                                                <span className="flex items-center gap-1 text-green-500">
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    Indexing in progress
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <button
                                        onClick={() => handleRemoveFolder(folder.id)}
                                        className="p-2.5 text-slate-500 hover:text-red-400 bg-slate-950 hover:bg-slate-800 border border-slate-800/60 hover:border-red-500/20 rounded-xl transition-all cursor-pointer"
                                        title="Remove folder from index"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Active Scanning Status */}
            {isScanning && (
                <section className="glass-panel p-6 rounded-2xl border-green-500/30 bg-green-500/[0.01] space-y-4">
                    <div className="flex justify-between items-center">
                        <div className="space-y-0.5">
                            <h3 className="font-bold text-green-500 text-sm uppercase tracking-wider flex items-center gap-2">
                                <Activity className="w-4 h-4 animate-pulse" />
                                Active Scan Progress
                            </h3>
                            <p className="text-xs text-slate-400">Processing face detection and extraction pipelines offline...</p>
                        </div>
                        <button
                            onClick={handleCancelScan}
                            className="flex items-center gap-1 text-xs font-bold bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-slate-950 border border-red-500/20 px-3 py-2 rounded-xl transition-all cursor-pointer"
                        >
                            <XOctagon className="w-3.5 h-3.5" />
                            Cancel Scan
                        </button>
                    </div>

                    <div className="space-y-2.5 bg-slate-900/40 p-4 rounded-xl border border-slate-800">
                        <div className="text-xs text-slate-300 font-semibold truncate" title={scanProgress.current_file}>
                            Current: <span className="font-mono font-medium text-slate-400">{scanProgress.current_file}</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <div className="flex-1 bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-850">
                                <div 
                                    className="bg-green-500 h-2 transition-all duration-300"
                                    style={{ width: `${percent}%` }}
                                ></div>
                            </div>
                            <span className="text-xs font-bold text-slate-200 w-8 text-right">{percent}%</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-medium">
                            Processed {scanProgress.processed_files} out of {scanProgress.total_files} images in <span className="text-slate-300 truncate font-mono">{scanProgress.folder_path}</span>
                        </div>
                    </div>
                </section>
            )}

            {/* Face Clustering Calibration */}
            <section className="glass-panel p-6 rounded-2xl space-y-6">
                <div>
                    <h3 className="font-bold text-slate-100 text-lg flex items-center gap-2">
                        <Sliders className="w-5 h-5 text-green-500" />
                        Face Clustering Calibration (DBSCAN)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">Calibrate the mathematical sensitivity for grouping similar faces together.</p>
                </div>

                <div className="bg-slate-900 border border-slate-800/80 rounded-xl p-5 flex flex-col md:flex-row md:items-center gap-6">
                    <div className="flex-1 space-y-3">
                        <div className="flex justify-between text-xs font-bold">
                            <span className="text-slate-400 uppercase tracking-wider">Cosine Distance Threshold (eps)</span>
                            <span className="text-green-500 font-mono text-sm">{epsThreshold.toFixed(2)}</span>
                        </div>
                        <input
                            type="range"
                            min="0.30"
                            max="0.80"
                            step="0.05"
                            value={epsThreshold}
                            onChange={(e) => setEpsThreshold(parseFloat(e.target.value))}
                            className="w-full h-1.5 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-green-500"
                        />
                        <div className="flex justify-between text-[10px] text-slate-500 font-semibold uppercase">
                            <span>Strict (Less Merges)</span>
                            <span>Loose (More Merges)</span>
                        </div>
                    </div>

                    <div className="shrink-0 flex flex-col gap-2">
                        <button
                            onClick={handleRunClustering}
                            disabled={clustering}
                            className="flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 disabled:bg-green-700 text-slate-950 font-bold px-5 py-3 rounded-xl text-sm transition-all shadow-lg shadow-green-500/10 cursor-pointer w-full md:w-auto"
                        >
                            {clustering ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Play className="w-4 h-4 stroke-[2.5px]" />
                            )}
                            Re-Run Face Clustering
                        </button>
                    </div>
                </div>

                {/* Status log box */}
                {clusteringStatus && (
                    <div className="text-[11px] font-mono p-4 bg-slate-950 border border-slate-900 rounded-xl text-slate-300">
                        {clusteringStatus}
                    </div>
                )}
            </section>
        </div>
    );
}
