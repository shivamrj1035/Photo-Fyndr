import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    ArrowLeft, 
    Download, 
    ArrowUpDown, 
    Calendar,
    Folder,
    Trash2
} from "lucide-react";

interface ImageResult {
    id: number;
    path: String;
    hash: String;
    file_size: number;
    capture_date: string;
    width: number;
    height: number;
    face_count: number;
}

export default function PersonTimeline() {
    const { selectedPersonId, selectedPersonName, selectPerson, refreshTrigger, triggerRefresh } = useAppStore();
    const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
    const [exporting, setExporting] = useState(false);

    // Fetch images for timeline
    const { data: images = [], isLoading } = useQuery<ImageResult[]>({
        queryKey: ["personTimeline", selectedPersonId, sortOrder, refreshTrigger],
        queryFn: () => invoke("get_person_timeline", { 
            personId: selectedPersonId, 
            sortOrder 
        }),
        enabled: selectedPersonId !== null,
    });

    const handleBack = () => {
        selectPerson(null, null);
    };

    const handleExport = async () => {
        if (selectedPersonId === null) return;
        
        try {
            // Pick export destination folder
            const destFolder = await invoke<string | null>("select_directory");
            if (!destFolder) return; // User cancelled
            
            setExporting(true);
            const statusMsg = await invoke<string>("export_person", {
                personId: selectedPersonId,
                destDir: destFolder
            });
            alert(statusMsg);
        } catch (e: any) {
            alert(`Export failed: ${e}`);
        } finally {
            setExporting(false);
        }
    };

    const handleDeleteImage = async (imageId: number, e: React.MouseEvent) => {
        e.stopPropagation();
        const confirmDelete = window.confirm(
            "Are you sure you want to delete this photo from disk? This cannot be undone."
        );
        if (!confirmDelete) return;

        try {
            await invoke("delete_photo", { id: imageId });
            triggerRefresh();
        } catch (e) {
            alert(`Failed to delete photo: ${e}`);
        }
    };

    // Group images by date (e.g. YYYY-MM-DD)
    const groupedImages: { [date: string]: ImageResult[] } = {};
    images.forEach(img => {
        // Parse capture date to local date string
        const dateStr = img.capture_date 
            ? new Date(img.capture_date).toLocaleDateString(undefined, { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
              })
            : "Unknown Capture Date";
        
        if (!groupedImages[dateStr]) {
            groupedImages[dateStr] = [];
        }
        groupedImages[dateStr].push(img);
    });

    const dateKeys = Object.keys(groupedImages);

    const displayName = selectedPersonName || `Unknown Person #${selectedPersonId}`;

    if (isLoading) {
        return (
            <div className="flex-1 bg-slate-950 p-8 flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-400 text-sm font-medium">Reconstructing timeline...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 bg-slate-950 p-8 overflow-y-auto flex flex-col">
            {/* Header section */}
            <header className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-900 pb-6">
                <div className="flex items-center gap-4">
                    <button 
                        onClick={handleBack}
                        className="p-3 bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700 rounded-xl transition-all cursor-pointer"
                        title="Back to gallery"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div>
                        <h2 className="text-2xl font-bold text-slate-100 tracking-tight">{displayName}</h2>
                        <p className="text-slate-400 mt-0.5 text-xs font-semibold uppercase tracking-wider text-green-500">
                            {images.length} Photos in Timeline
                        </p>
                    </div>
                </div>

                {/* Toolbar */}
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => setSortOrder(prev => prev === "newest" ? "oldest" : "newest")}
                        className="flex items-center gap-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 font-semibold px-4 py-2.5 rounded-xl text-sm transition-all cursor-pointer"
                    >
                        <ArrowUpDown className="w-4 h-4" />
                        Sort: {sortOrder === "newest" ? "Newest First" : "Oldest First"}
                    </button>

                    <button
                        onClick={handleExport}
                        disabled={exporting}
                        className="flex items-center gap-2 bg-green-500 disabled:bg-green-700 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-sm hover:bg-green-400 disabled:cursor-not-allowed transition-all shadow-lg shadow-green-500/15 cursor-pointer"
                    >
                        <Download className="w-4 h-4" />
                        {exporting ? "Exporting..." : "Export Photos"}
                    </button>
                </div>
            </header>

            {/* Timeline display */}
            {dateKeys.length === 0 ? (
                <div className="flex-1 border border-slate-800/80 rounded-2xl flex flex-col items-center justify-center p-12 text-center">
                    <Calendar className="w-12 h-12 text-slate-700 mb-4" />
                    <h3 className="font-bold text-slate-300 text-lg">No photos found</h3>
                    <p className="text-slate-500 text-sm max-w-sm mt-1">
                        No indexed photos match this person's cluster.
                    </p>
                </div>
            ) : (
                <div className="space-y-10 pl-6 border-l border-slate-800 relative">
                    {dateKeys.map((dateStr) => (
                        <div key={dateStr} className="relative space-y-4">
                            {/* Dot on line */}
                            <div className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full bg-slate-950 border-2 border-green-500"></div>

                            {/* Date Heading */}
                            <h3 className="font-bold text-slate-200 text-sm tracking-wide flex items-center gap-2">
                                <Calendar className="w-4 h-4 text-green-500/80" />
                                {dateStr}
                            </h3>

                            {/* Images Grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                                {groupedImages[dateStr].map((img) => {
                                    const webviewUrl = convertFileSrc(img.path.toString());
                                    const filename = img.path.substring(img.path.lastIndexOf('\\') + 1);
                                    const foldername = img.path.substring(0, img.path.lastIndexOf('\\'));
                                    const folderBasename = foldername.substring(foldername.lastIndexOf('\\') + 1);
                                    const fileSizeMB = (img.file_size / (1024 * 1024)).toFixed(2);

                                    return (
                                        <div 
                                            key={img.id}
                                            className="glass-panel rounded-xl overflow-hidden aspect-square relative group hover:border-slate-700 transition-all"
                                        >
                                            <img 
                                                src={webviewUrl} 
                                                alt={filename}
                                                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                                                loading="lazy"
                                            />

                                            {/* Delete Overlay */}
                                            <button 
                                                onClick={(e) => handleDeleteImage(img.id, e)}
                                                className="absolute top-2 right-2 p-1.5 bg-slate-950/80 border border-slate-800/80 text-red-400 hover:text-red-300 hover:bg-slate-900 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200 cursor-pointer"
                                                title="Delete photo from disk"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>

                                            {/* Metadata Overlay on Hover */}
                                            <div className="absolute inset-x-0 bottom-0 bg-slate-950/90 border-t border-slate-900 p-2.5 translate-y-full group-hover:translate-y-0 transition-transform duration-300 flex flex-col gap-1 text-[10px] text-slate-300">
                                                <div className="font-bold truncate text-slate-100" title={filename}>
                                                    {filename}
                                                </div>
                                                <div className="flex items-center gap-1 text-slate-400 truncate" title={img.path.toString()}>
                                                    <Folder className="w-3 h-3 text-slate-500 shrink-0" />
                                                    <span>{folderBasename}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 text-slate-400 border-t border-slate-900 mt-1 pt-1 font-medium">
                                                    <span>{img.width}x{img.height}</span>
                                                    <span className="w-1 h-1 bg-slate-600 rounded-full"></span>
                                                    <span>{fileSizeMB} MB</span>
                                                    <span className="w-1 h-1 bg-slate-600 rounded-full"></span>
                                                    <span>👤 {img.face_count}</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
