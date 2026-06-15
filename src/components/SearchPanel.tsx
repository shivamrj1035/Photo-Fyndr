import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    Search, 
    Folder, 
    Calendar, 
    Users,
    FileImage,
    ImageIcon
} from "lucide-react";

interface FolderType {
    id: number;
    path: string;
    added_at: string;
    last_scanned_at: string | null;
    status: string;
}

interface ImageResult {
    id: number;
    path: string;
    hash: string;
    file_size: number;
    capture_date: string;
    width: number;
    height: number;
    face_count: number;
}

export default function SearchPanel() {
    const { refreshTrigger } = useAppStore();

    // Search filters state
    const [personName, setPersonName] = useState("");
    const [folderId, setFolderId] = useState<string>("");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [faceCountMin, setFaceCountMin] = useState<string>("");
    const [faceCountMax, setFaceCountMax] = useState<string>("");
    const [fileType, setFileType] = useState("");

    const [results, setResults] = useState<ImageResult[]>([]);
    const [searching, setSearching] = useState(false);

    // Fetch folders for dropdown list
    const { data: folders = [] } = useQuery<FolderType[]>({
        queryKey: ["folders", refreshTrigger],
        queryFn: () => invoke("get_folders"),
    });

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        setSearching(true);

        const filters = {
            person_name: personName.trim() === "" ? null : personName,
            folder_id: folderId === "" ? null : parseInt(folderId),
            start_date: startDate === "" ? null : new Date(startDate).toISOString().split('T')[0],
            end_date: endDate === "" ? null : new Date(endDate).toISOString().split('T')[0],
            face_count_min: faceCountMin === "" ? null : parseInt(faceCountMin),
            face_count_max: faceCountMax === "" ? null : parseInt(faceCountMax),
            file_type: fileType === "" ? null : fileType,
        };

        try {
            const data = await invoke<ImageResult[]>("search_photos", { filters });
            setResults(data);
        } catch (err) {
            alert(`Search failed: ${err}`);
        } finally {
            setSearching(false);
        }
    };

    return (
        <div className="flex-1 bg-slate-950 flex overflow-hidden">
            {/* Filters Sidebar */}
            <aside className="w-80 border-r border-slate-900 bg-slate-900/40 p-6 overflow-y-auto flex flex-col gap-6">
                <div>
                    <h3 className="font-bold text-lg text-slate-100 flex items-center gap-2">
                        <Search className="w-5 h-5 text-green-500" />
                        Filters
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">Refine your photo search query</p>
                </div>

                <form onSubmit={handleSearch} className="space-y-5 flex-1">
                    {/* Person Name */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            Person Name
                        </label>
                        <input
                            type="text"
                            placeholder="e.g. Shivam"
                            value={personName}
                            onChange={(e) => setPersonName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-3 py-2 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                        />
                    </div>

                    {/* Folder */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Folder className="w-3.5 h-3.5" />
                            Folder Location
                        </label>
                        <select
                            value={folderId}
                            onChange={(e) => setFolderId(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-3 py-2 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                        >
                            <option value="">All Scanned Folders</option>
                            {folders.map(f => (
                                <option key={f.id} value={f.id}>{f.path}</option>
                            ))}
                        </select>
                    </div>

                    {/* Date Range */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" />
                            Date Range
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-2 py-1.5 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                                title="Start Date"
                            />
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-2 py-1.5 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                                title="End Date"
                            />
                        </div>
                    </div>

                    {/* Face Count */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            Face Count Range
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                type="number"
                                placeholder="Min"
                                min="0"
                                value={faceCountMin}
                                onChange={(e) => setFaceCountMin(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-2 py-1.5 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                            />
                            <input
                                type="number"
                                placeholder="Max"
                                min="0"
                                value={faceCountMax}
                                onChange={(e) => setFaceCountMax(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-2 py-1.5 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                            />
                        </div>
                    </div>

                    {/* File Type */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <FileImage className="w-3.5 h-3.5" />
                            Image Format
                        </label>
                        <select
                            value={fileType}
                            onChange={(e) => setFileType(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 text-slate-200 px-3 py-2 rounded-xl text-xs focus:border-green-500/50 focus:outline-none"
                        >
                            <option value="">All Formats</option>
                            <option value="jpg">JPEG / JPG</option>
                            <option value="png">PNG</option>
                            <option value="webp">WEBP</option>
                            <option value="heic">HEIC / HEIF</option>
                        </select>
                    </div>

                    {/* Search Submit */}
                    <button
                        type="submit"
                        disabled={searching}
                        className="w-full py-3 bg-green-500 text-slate-950 font-bold rounded-xl text-sm hover:bg-green-400 transition-colors shadow-lg shadow-green-500/10 cursor-pointer flex items-center justify-center gap-2"
                    >
                        <Search className="w-4 h-4 stroke-[2.5px]" />
                        {searching ? "Searching..." : "Apply Search"}
                    </button>
                </form>
            </aside>

            {/* Results Grid */}
            <main className="flex-1 p-8 overflow-y-auto flex flex-col">
                <header className="mb-6">
                    <h2 className="text-xl font-bold text-slate-100">Results</h2>
                    <p className="text-xs text-slate-400 mt-0.5">{results.length} matching photos found</p>
                </header>

                {searching ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-3">
                        <div className="w-10 h-10 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                        <p className="text-slate-400 text-xs font-semibold">Applying search filters...</p>
                    </div>
                ) : results.length === 0 ? (
                    <div className="flex-1 border-2 border-dashed border-slate-850 rounded-2xl flex flex-col items-center justify-center p-12 text-center">
                        <ImageIcon className="w-12 h-12 text-slate-700 mb-4 animate-pulse" />
                        <h3 className="font-bold text-slate-400 text-lg">No search results</h3>
                        <p className="text-slate-500 text-sm max-w-sm mt-1">
                            Set your filters in the sidebar and click "Apply Search" to find matches.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                        {results.map((img) => {
                            const webviewUrl = convertFileSrc(img.path);
                            const filename = img.path.substring(img.path.lastIndexOf('\\') + 1);
                            const foldername = img.path.substring(0, img.path.lastIndexOf('\\'));
                            const folderBasename = foldername.substring(foldername.lastIndexOf('\\') + 1);
                            const fileSizeMB = (img.file_size / (1024 * 1024)).toFixed(2);
                            const formattedDate = img.capture_date 
                                ? new Date(img.capture_date).toLocaleDateString()
                                : "N/A";

                            return (
                                <div 
                                    key={img.id}
                                    className="glass-panel rounded-xl overflow-hidden aspect-square relative group hover:border-slate-700 transition-all cursor-pointer"
                                >
                                    <img 
                                        src={webviewUrl} 
                                        alt={filename}
                                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                                        loading="lazy"
                                    />

                                    {/* Quick Info Overlay */}
                                    <div className="absolute inset-x-0 bottom-0 bg-slate-950/90 border-t border-slate-900 p-2 translate-y-full group-hover:translate-y-0 transition-transform duration-300 flex flex-col gap-0.5 text-[10px] text-slate-300">
                                        <div className="font-bold truncate text-slate-100" title={filename}>{filename}</div>
                                        <div className="flex items-center gap-1 text-slate-400 truncate">
                                            <Folder className="w-3 h-3 text-slate-500 shrink-0" />
                                            <span>{folderBasename}</span>
                                        </div>
                                        <div className="flex items-center justify-between border-t border-slate-900 mt-1 pt-1 font-semibold text-slate-400">
                                            <span>{formattedDate} • {fileSizeMB}MB</span>
                                            <span>👤 {img.face_count}</span>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
}
