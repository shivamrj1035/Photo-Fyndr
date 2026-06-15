import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { 
    Search, 
    Edit2, 
    Check, 
    X, 
    GitMerge,
    UserCheck,
    Calendar,
    Image as ImageIcon
} from "lucide-react";

interface Person {
    id: number;
    name: string | null;
    cover_face_id: number | null;
    cover_thumbnail_path: string | null;
    photo_count: number;
    last_seen: string;
}

export default function PeopleGallery() {
    const { refreshTrigger, triggerRefresh, selectPerson } = useAppStore();
    const [searchQuery, setSearchQuery] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editName, setEditName] = useState("");
    const [selectedIds, setSelectedIds] = useState<number[]>([]);


    // Fetch people
    const { data: people = [], isLoading } = useQuery<Person[]>({
        queryKey: ["people", refreshTrigger],
        queryFn: () => invoke("get_people"),
    });

    // Rename mutation
    const renameMutation = useMutation({
        mutationFn: ({ id, name }: { id: number; name: string }) => 
            invoke("rename_person", { id, name }),
        onSuccess: () => {
            setEditingId(null);
            triggerRefresh();
        }
    });

    // Merge mutation
    const mergeMutation = useMutation({
        mutationFn: ({ targetId, mergeId }: { targetId: number; mergeId: number }) => 
            invoke("merge_people", { targetId, mergeId }),
        onSuccess: () => {
            setSelectedIds([]);
            triggerRefresh();
        }
    });

    // Handlers
    const handleStartEdit = (person: Person, e: React.MouseEvent) => {
        e.stopPropagation(); // Prevent card navigation trigger
        setEditingId(person.id);
        setEditName(person.name || "");
    };

    const handleSaveEdit = (id: number, e: React.FormEvent) => {
        e.preventDefault();
        renameMutation.mutate({ id, name: editName });
    };

    const handleCancelEdit = (e: React.MouseEvent) => {
        e.stopPropagation();
        setEditingId(null);
    };

    const handleToggleSelect = (id: number, e: React.MouseEvent) => {
        e.stopPropagation();
        setSelectedIds(prev => 
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const handleMergeSelected = async () => {
        if (selectedIds.length < 2) return;
        
        // Target is the first person in selection
        const targetId = selectedIds[0];
        const targetName = people.find(p => p.id === targetId)?.name || `Person #${targetId}`;

        const confirmMerge = window.confirm(
            `Are you sure you want to merge these ${selectedIds.length} profiles into ${targetName}?`
        );

        if (!confirmMerge) return;

        // Perform merge operations sequentially
        for (let i = 1; i < selectedIds.length; i++) {
            await mergeMutation.mutateAsync({ targetId, mergeId: selectedIds[i] });
        }
    };

    // Filter people
    const filteredPeople = people.filter(p => {
        const displayName = p.name || `Unknown Person #${p.id}`;
        return displayName.toLowerCase().includes(searchQuery.toLowerCase());
    });

    if (isLoading) {
        return (
            <div className="flex-1 bg-slate-950 p-8 flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-400 text-sm font-medium">Scanning face index...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 bg-slate-950 p-8 overflow-y-auto flex flex-col">
            {/* Header section */}
            <header className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-bold text-slate-100 tracking-tight">People</h2>
                    <p className="text-slate-400 mt-1 text-sm">Review, rename, and merge face clusters detected in your images.</p>
                </div>
                
                {/* Search & Merge Actions */}
                <div className="flex items-center gap-3">
                    <div className="relative w-64">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="text"
                            placeholder="Filter by name..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 text-slate-200 pl-9 pr-4 py-2 rounded-xl text-sm focus:border-green-500/50 focus:outline-none transition-colors"
                        />
                    </div>

                    {selectedIds.length >= 2 && (
                        <button
                            onClick={handleMergeSelected}
                            className="flex items-center gap-2 bg-green-500 text-slate-950 font-bold px-4 py-2 rounded-xl text-sm hover:bg-green-400 transition-colors shadow-lg shadow-green-500/15 cursor-pointer"
                        >
                            <GitMerge className="w-4 h-4" />
                            Merge ({selectedIds.length})
                        </button>
                    )}
                </div>
            </header>

            {/* Gallery Grid */}
            {filteredPeople.length === 0 ? (
                <div className="flex-1 border-2 border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center p-12 text-center">
                    <UserCheck className="w-12 h-12 text-slate-600 mb-4 animate-bounce" />
                    <h3 className="font-bold text-slate-300 text-lg">No people found</h3>
                    <p className="text-slate-500 text-sm max-w-sm mt-1">
                        Try adding folders to scan in the Settings panel, or check if scanning is in progress.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                    {filteredPeople.map((person) => {
                        const isEditing = editingId === person.id;
                        const isSelected = selectedIds.includes(person.id);
                        const displayName = person.name || `Unknown Person #${person.id}`;
                        const formattedDate = person.last_seen 
                            ? new Date(person.last_seen).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                            : "N/A";

                        // Convert local thumbnail path to safe webview asset URL
                        const thumbUrl = person.cover_thumbnail_path 
                            ? convertFileSrc(person.cover_thumbnail_path) 
                            : null;

                        return (
                            <div 
                                key={person.id}
                                onClick={() => selectPerson(person.id, person.name)}
                                className={`glass-panel rounded-2xl overflow-hidden cursor-pointer relative group flex flex-col ${
                                    isSelected 
                                        ? "border-green-500 bg-slate-900/80 shadow-lg shadow-green-500/10" 
                                        : "hover:border-slate-700/80 transition-all duration-300"
                                }`}
                            >
                                {/* Checkbox for merging */}
                                <div 
                                    onClick={(e) => handleToggleSelect(person.id, e)}
                                    className={`absolute top-3 right-3 w-5 h-5 rounded-md border flex items-center justify-center transition-all z-10 ${
                                        isSelected 
                                            ? "bg-green-500 border-green-500 text-slate-950" 
                                            : "border-slate-600 bg-slate-950/80 opacity-0 group-hover:opacity-100"
                                    }`}
                                >
                                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                                </div>

                                {/* Thumbnail Area */}
                                <div className="aspect-square bg-slate-950 overflow-hidden relative">
                                    {thumbUrl ? (
                                        <img 
                                            src={thumbUrl} 
                                            alt={displayName}
                                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                                            loading="lazy"
                                        />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center text-slate-600 bg-slate-900">
                                            <UserCheck className="w-12 h-12" />
                                        </div>
                                    )}
                                </div>

                                {/* Details Area */}
                                <div className="p-4 flex-1 flex flex-col justify-between">
                                    <div className="space-y-1">
                                        {isEditing ? (
                                            <form 
                                                onSubmit={(e) => handleSaveEdit(person.id, e)}
                                                onClick={(e) => e.stopPropagation()} // Stop navigation
                                                className="flex items-center gap-1.5"
                                            >
                                                <input
                                                    type="text"
                                                    value={editName}
                                                    onChange={(e) => setEditName(e.target.value)}
                                                    className="w-full bg-slate-950 border border-slate-700 text-xs px-2 py-1 rounded text-slate-100 focus:outline-none focus:border-green-500"
                                                    autoFocus
                                                />
                                                <button type="submit" className="text-green-500 p-0.5 hover:bg-slate-800 rounded">
                                                    <Check className="w-3.5 h-3.5" />
                                                </button>
                                                <button onClick={handleCancelEdit} className="text-slate-400 p-0.5 hover:bg-slate-800 rounded">
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            </form>
                                        ) : (
                                            <div className="flex items-center justify-between group/name">
                                                <h4 className="font-bold text-slate-200 text-sm truncate max-w-[80%] pr-1" title={displayName}>
                                                    {displayName}
                                                </h4>
                                                <button 
                                                    onClick={(e) => handleStartEdit(person, e)}
                                                    className="text-slate-400 hover:text-green-500 p-1 opacity-0 group-hover/name:opacity-100 transition-opacity"
                                                    title="Rename"
                                                >
                                                    <Edit2 className="w-3 h-3" />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    
                                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-medium mt-3 border-t border-slate-800/60 pt-2">
                                        <span className="flex items-center gap-1">
                                            <ImageIcon className="w-3 h-3 text-slate-500" />
                                            {person.photo_count}
                                        </span>
                                        <span className="flex items-center gap-1 truncate max-w-[65%]">
                                            <Calendar className="w-3 h-3 text-slate-500 shrink-0" />
                                            {formattedDate}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
