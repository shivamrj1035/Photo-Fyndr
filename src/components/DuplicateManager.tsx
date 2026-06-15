import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    Copy, 
    Images, 
    Trash2, 
    AlertTriangle, 
    CheckCircle,
    Folder
} from "lucide-react";

interface ImageSearchResult {
    id: number;
    path: string;
    folder_id: number;
    hash: string;
    file_size: number;
    capture_date: string;
    width: number;
    height: number;
    face_count: number;
}

interface DuplicateGroup {
    hash: string;
    images: ImageSearchResult[];
}

interface BurstGroup {
    key_time: string;
    images: ImageSearchResult[];
}

export default function DuplicateManager() {
    const { refreshTrigger, triggerRefresh } = useAppStore();
    const [subTab, setSubTab] = useState<"exact" | "burst">("exact");
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [deleting, setDeleting] = useState(false);

    // Fetch exact duplicates
    const { data: exactGroups = [], isLoading: loadingExact } = useQuery<DuplicateGroup[]>({
        queryKey: ["exactDuplicates", refreshTrigger],
        queryFn: () => invoke("get_exact_duplicates"),
        enabled: subTab === "exact",
    });

    // Fetch burst groups
    const { data: burstGroups = [], isLoading: loadingBurst } = useQuery<BurstGroup[]>({
        queryKey: ["burstPhotos", refreshTrigger],
        queryFn: () => invoke("get_burst_photos"),
        enabled: subTab === "burst",
    });

    // Delete mutation
    const deleteMutation = useMutation({
        mutationFn: (id: number) => invoke("delete_photo", { id }),
        onSuccess: () => {
            triggerRefresh();
        }
    });

    const handleDeleteSingle = async (id: number, path: string) => {
        const filename = path.substring(path.lastIndexOf('\\') + 1);
        const confirmDelete = window.confirm(
            `Are you sure you want to permanently delete "${filename}" from disk?`
        );
        if (!confirmDelete) return;

        try {
            await deleteMutation.mutateAsync(id);
            setSelectedIds(prev => prev.filter(x => x !== id));
        } catch (e) {
            alert(`Delete failed: ${e}`);
        }
    };

    const handleDeleteSelected = async () => {
        if (selectedIds.length === 0) return;

        const confirmDelete = window.confirm(
            `Are you sure you want to delete all ${selectedIds.length} selected duplicate files? This will physically remove them from your disk.`
        );
        if (!confirmDelete) return;

        setDeleting(true);
        try {
            for (const id of selectedIds) {
                await invoke("delete_photo", { id });
            }
            setSelectedIds([]);
            triggerRefresh();
            alert("Selected duplicates deleted successfully.");
        } catch (e) {
            alert(`Error during deletion: ${e}`);
        } finally {
            setDeleting(false);
        }
    };

    const handleSelectAllDuplicates = () => {
        const allDupIds: number[] = [];
        
        if (subTab === "exact") {
            exactGroups.forEach(group => {
                // Keep the first one, select others for deletion
                group.images.slice(1).forEach(img => {
                    allDupIds.push(img.id);
                });
            });
        } else {
            burstGroups.forEach(group => {
                // Keep the first one, select others for deletion
                group.images.slice(1).forEach(img => {
                    allDupIds.push(img.id);
                });
            });
        }

        setSelectedIds(allDupIds);
    };

    const handleToggleSelect = (id: number) => {
        setSelectedIds(prev => 
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const isLoading = loadingExact || loadingBurst;
    const hasDuplicates = subTab === "exact" ? exactGroups.length > 0 : burstGroups.length > 0;

    return (
        <div className="flex-1 bg-slate-950 p-8 overflow-y-auto flex flex-col">
            {/* Header */}
            <header className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-bold text-slate-100 tracking-tight">Duplicates Manager</h2>
                    <p className="text-slate-400 mt-1 text-sm">Review identical photo files and burst mode sequences to free up storage.</p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                    {hasDuplicates && (
                        <>
                            <button
                                onClick={handleSelectAllDuplicates}
                                className="px-4 py-2 border border-slate-800 hover:border-slate-700 text-slate-300 font-semibold rounded-xl text-sm transition-all cursor-pointer"
                            >
                                Select Recommended Deletes
                            </button>
                            {selectedIds.length > 0 && (
                                <button
                                    onClick={handleDeleteSelected}
                                    disabled={deleting}
                                    className="flex items-center gap-2 bg-red-500 hover:bg-red-400 disabled:bg-red-700 text-slate-950 font-bold px-4 py-2 rounded-xl text-sm transition-all shadow-lg shadow-red-500/10 cursor-pointer"
                                >
                                    <Trash2 className="w-4 h-4" />
                                    {deleting ? "Deleting..." : `Delete Selected (${selectedIds.length})`}
                                </button>
                            )}
                        </>
                    )}
                </div>
            </header>

            {/* Sub-Tabs */}
            <div className="flex border-b border-slate-900 mb-8">
                <button
                    onClick={() => { setSubTab("exact"); setSelectedIds([]); }}
                    className={`px-6 py-3 font-semibold text-sm cursor-pointer transition-all border-b-2 ${
                        subTab === "exact"
                            ? "border-green-500 text-green-500"
                            : "border-transparent text-slate-400 hover:text-slate-200"
                    }`}
                >
                    <div className="flex items-center gap-2">
                        <Copy className="w-4 h-4" />
                        Exact Duplicates
                    </div>
                </button>
                <button
                    onClick={() => { setSubTab("burst"); setSelectedIds([]); }}
                    className={`px-6 py-3 font-semibold text-sm cursor-pointer transition-all border-b-2 ${
                        subTab === "burst"
                            ? "border-green-500 text-green-500"
                            : "border-transparent text-slate-400 hover:text-slate-200"
                    }`}
                >
                    <div className="flex items-center gap-2">
                        <Images className="w-4 h-4" />
                        Burst Mode Photos
                    </div>
                </button>
            </div>

            {/* Content Display */}
            {isLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3">
                    <div className="w-10 h-10 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-400 text-sm font-medium">Scanning duplicate database...</p>
                </div>
            ) : !hasDuplicates ? (
                <div className="flex-1 border-2 border-dashed border-slate-850 rounded-2xl flex flex-col items-center justify-center p-12 text-center">
                    <CheckCircle className="w-12 h-12 text-green-500/30 mb-4 animate-pulse" />
                    <h3 className="font-bold text-slate-300 text-lg">No duplicate images found</h3>
                    <p className="text-slate-500 text-sm max-w-sm mt-1">
                        Your library is clean! {subTab === "exact" ? "No identical files" : "No high-frequency burst sequences"} found.
                    </p>
                </div>
            ) : (
                <div className="space-y-10">
                    {subTab === "exact" ? (
                        exactGroups.map((group) => {
                            const fileSizeMB = ((group.images[0].file_size) / (1024 * 1024)).toFixed(2);
                            return (
                                <div key={group.hash} className="glass-panel rounded-2xl p-6 border border-slate-800 space-y-4">
                                    <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs bg-slate-950 text-slate-400 px-2.5 py-1 rounded-lg border border-slate-800 font-mono">
                                                SHA256: {group.hash.substring(0, 10)}...
                                            </span>
                                            <span className="text-xs text-slate-400">({group.images.length} duplicate files)</span>
                                        </div>
                                        <div className="text-xs font-semibold text-green-500 bg-green-500/5 px-2.5 py-1 rounded-lg border border-green-500/10">
                                            Size: {fileSizeMB} MB
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                        {group.images.map((img, i) => {
                                            const isKeep = i === 0;
                                            const isChecked = selectedIds.includes(img.id);
                                            const webviewUrl = convertFileSrc(img.path);
                                            const filename = img.path.substring(img.path.lastIndexOf('\\') + 1);
                                            const foldername = img.path.substring(0, img.path.lastIndexOf('\\'));

                                            return (
                                                <div 
                                                    key={img.id}
                                                    onClick={() => !isKeep && handleToggleSelect(img.id)}
                                                    className={`glass-panel rounded-xl overflow-hidden p-3 flex gap-4 items-center relative transition-all ${
                                                        isKeep 
                                                            ? "border-green-500/40 bg-green-500/[0.02]" 
                                                            : "cursor-pointer hover:border-slate-700"
                                                    }`}
                                                >
                                                    {/* Select Box for deleting (non-keep items only) */}
                                                    {!isKeep && (
                                                        <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                                                            isChecked ? "bg-red-500 border-red-500 text-slate-950" : "border-slate-600 bg-slate-950"
                                                        }`}>
                                                            {isChecked && <CheckCircle className="w-3.5 h-3.5 stroke-[2.5px] text-slate-950 fill-none" />}
                                                        </div>
                                                    )}

                                                    {/* Thumbnail */}
                                                    <div className="w-20 h-20 bg-slate-950 rounded-lg overflow-hidden shrink-0">
                                                        <img src={webviewUrl} alt={filename} className="w-full h-full object-cover" />
                                                    </div>

                                                    {/* Details */}
                                                    <div className="flex-1 min-w-0 space-y-1 text-left">
                                                        <div className="font-bold text-xs text-slate-200 truncate" title={filename}>{filename}</div>
                                                        <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                                                            <Folder className="w-3 h-3 text-slate-500 shrink-0" />
                                                            <span title={foldername}>{foldername}</span>
                                                        </div>
                                                        
                                                        {isKeep ? (
                                                            <span className="inline-block text-[9px] bg-green-500 text-slate-950 font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                                                                Keep (Original)
                                                            </span>
                                                        ) : (
                                                            <button 
                                                                onClick={(e) => { e.stopPropagation(); handleDeleteSingle(img.id, img.path); }}
                                                                className="text-[10px] text-red-400 hover:text-red-300 font-semibold flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <Trash2 className="w-3 h-3" />
                                                                Delete now
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })
                    ) : (
                        burstGroups.map((group, gIdx) => {
                            const dateStr = new Date(group.key_time).toLocaleString();
                            return (
                                <div key={gIdx} className="glass-panel rounded-2xl p-6 border border-slate-800 space-y-4">
                                    <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                                        <div className="flex items-center gap-2">
                                            <AlertTriangle className="w-4 h-4 text-yellow-500" />
                                            <span className="text-xs text-slate-300 font-semibold">
                                                Burst Sequence ({group.images.length} photos)
                                            </span>
                                        </div>
                                        <div className="text-xs text-slate-400 font-medium font-mono">
                                            Time: {dateStr}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                        {group.images.map((img, i) => {
                                            const isKeep = i === 0;
                                            const isChecked = selectedIds.includes(img.id);
                                            const webviewUrl = convertFileSrc(img.path);
                                            const filename = img.path.substring(img.path.lastIndexOf('\\') + 1);
                                            const foldername = img.path.substring(0, img.path.lastIndexOf('\\'));
                                            const sizeMB = (img.file_size / (1024 * 1024)).toFixed(2);

                                            return (
                                                <div 
                                                    key={img.id}
                                                    onClick={() => !isKeep && handleToggleSelect(img.id)}
                                                    className={`glass-panel rounded-xl overflow-hidden p-3 flex gap-4 items-center relative transition-all ${
                                                        isKeep 
                                                            ? "border-green-500/40 bg-green-500/[0.02]" 
                                                            : "cursor-pointer hover:border-slate-700"
                                                    }`}
                                                >
                                                    {/* Select Box for deleting (non-keep items only) */}
                                                    {!isKeep && (
                                                        <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                                                            isChecked ? "bg-red-500 border-red-500 text-slate-950" : "border-slate-600 bg-slate-950"
                                                        }`}>
                                                            {isChecked && <CheckCircle className="w-3.5 h-3.5 stroke-[2.5px] text-slate-950 fill-none" />}
                                                        </div>
                                                    )}

                                                    {/* Thumbnail */}
                                                    <div className="w-20 h-20 bg-slate-950 rounded-lg overflow-hidden shrink-0">
                                                        <img src={webviewUrl} alt={filename} className="w-full h-full object-cover" />
                                                    </div>

                                                    {/* Details */}
                                                    <div className="flex-1 min-w-0 space-y-1 text-left">
                                                        <div className="font-bold text-xs text-slate-200 truncate" title={filename}>{filename}</div>
                                                        <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                                                            <Folder className="w-3 h-3 text-slate-500 shrink-0" />
                                                            <span title={foldername}>{foldername}</span>
                                                        </div>
                                                        <div className="text-[10px] text-slate-500">{sizeMB} MB • {img.width}x{img.height}</div>
                                                        
                                                        {isKeep ? (
                                                            <span className="inline-block text-[9px] bg-green-500 text-slate-950 font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                                                                Keep (Best Choice)
                                                            </span>
                                                        ) : (
                                                            <button 
                                                                onClick={(e) => { e.stopPropagation(); handleDeleteSingle(img.id, img.path); }}
                                                                className="text-[10px] text-red-400 hover:text-red-300 font-semibold flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <Trash2 className="w-3 h-3" />
                                                                Delete now
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
}
