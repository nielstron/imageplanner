"use client";

import { ChangeEvent, DragEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { zipSync } from "fflate";

type Poster = {
  id: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  color: string;
  borderColor: string;
  borderWidth: number;
};

type ArtworkEdge = "left" | "right" | "top" | "bottom";

type DragState = {
  id: number;
  kind: "poster" | "image" | "image-resize" | "image-crop";
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  edge?: ArtworkEdge;
  startWidth?: number;
  startHeight?: number;
  cropOrigin?: CropRect;
  originArtworkX?: number;
  originArtworkY?: number;
};

type CornerName = "tl" | "tr" | "br" | "bl";
type Point = { x: number; y: number };
type Corners = Record<CornerName, Point>;
type CropRect = { left: number; top: number; right: number; bottom: number };
type CropEdge = keyof CropRect;
type WebKitGestureEvent = Event & { scale: number; clientX: number; clientY: number };

type ProjectState = {
  version: number;
  wallWidth: number;
  wallHeight: number;
  referenceWidth: number;
  referenceHeight: number;
  background: string | null;
  uncroppedBackground: string | null;
  uncroppedWallWidth: number;
  uncroppedWallHeight: number;
  sourceBackground: string | null;
  backgroundName: string;
  sourceAspect: number;
  sourceAlreadyStraight?: boolean;
  corners: Corners;
  posters: Poster[];
  postersLocked?: boolean;
  selectedId: number;
  artwork: string | null;
  artworkName: string;
  artworkScale: number;
  artworkX: number;
  artworkY: number;
  artworkLockedToPosters?: boolean;
  artworkRotation?: number;
  artworkCrop?: CropRect;
  artworkBrightness?: number;
  artworkContrast?: number;
  artworkSaturation?: number;
  artworkHue?: number;
  cropRect: CropRect;
  appliedCropRect: CropRect;
};

const openProjectDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("wallspace", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("projects");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const saveLocalProject = async (project: ProjectState) => {
  const database = await openProjectDatabase();
  const transaction = database.transaction("projects", "readwrite");
  transaction.objectStore("projects").put(project, "active");
  await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
  database.close();
};

const loadLocalProject = async () => {
  const database = await openProjectDatabase();
  const transaction = database.transaction("projects", "readonly");
  const request = transaction.objectStore("projects").get("active");
  const project = await new Promise<ProjectState | undefined>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  database.close();
  return project;
};

const INITIAL_POSTERS: Poster[] = [
  { id: 1, name: "Poster 01", width: 50, height: 70, x: 104, y: 42, color: "sun", borderColor: "#f7f2e9", borderWidth: 2 },
  { id: 2, name: "Poster 02", width: 30, height: 40, x: 204, y: 61, color: "split", borderColor: "#f7f2e9", borderWidth: 2 },
];

const PROJECT_VERSION = 2;
const SAMPLE_ARTWORK_NAME = "One shared artwork — sample";

const createSampleArtwork = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1000;
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, "#123f3b");
  gradient.addColorStop(.52, "#df9d21");
  gradient.addColorStop(1, "#c94f32");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.lineCap = "round";
  for (let index = 0; index < 4; index += 1) {
    context.strokeStyle = index % 2 ? "#efc763" : "#1f5a4a";
    context.lineWidth = 88;
    context.beginPath();
    context.moveTo(-120, 480 + index * 155);
    context.bezierCurveTo(380, 180 + index * 170, 970, 760 + index * 40, 1730, 360 + index * 120);
    context.stroke();
  }
  context.strokeStyle = "#fff7e8";
  context.lineWidth = 110;
  context.beginPath();
  context.moveTo(-40, 285);
  context.lineTo(1640, 285);
  context.stroke();
  context.fillStyle = "#173f38";
  context.font = "900 104px Arial, sans-serif";
  context.textAlign = "center";
  context.fillText("ONE SHARED ARTWORK", canvas.width / 2, 320);
  return canvas.toDataURL("image/png");
};

const migrateProject = (project: ProjectState): ProjectState => {
  if (project.version < PROJECT_VERSION && !project.artwork) {
    return { ...project, version: PROJECT_VERSION, artwork: createSampleArtwork(), artworkName: SAMPLE_ARTWORK_NAME };
  }
  return project;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function AdjustmentSlider({ label, value, min, max, reset, unit, onChange }: { label: string; value: number; min: number; max: number; reset: number; unit: string; onChange: (value: number) => void }) {
  const changeBy = (amount: number) => onChange(clamp(value + amount, min, max));
  const name = `Artwork ${label.toLowerCase()}`;
  return <div className="adjustment-row">
    <div className="adjustment-heading"><span>{label}</span><span><b>{value}{unit}</b><button type="button" aria-label={`Reset artwork ${label.toLowerCase()}`} onClick={() => onChange(reset)}>↺</button></span></div>
    <div className="slider-nudge"><button type="button" aria-label={`Decrease ${name.toLowerCase()} by 1`} onClick={() => changeBy(-1)}>−1</button><input aria-label={name} type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /><button type="button" aria-label={`Increase ${name.toLowerCase()} by 1`} onClick={() => changeBy(1)}>+1</button></div>
  </div>;
}

function DimensionInput({ label, value, onCommit, min = 5 }: { label: string; value: number; onCommit: (value: number) => void; min?: number }) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    if (draft.trim() === "") setDraft(String(value));
    else onCommit(Number(draft));
  };
  return <label>{label} <span><input aria-label={`Poster ${label.toLowerCase()} in centimeters`} type="number" min={min} step={min === 0 ? .1 : 1} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /> cm</span></label>;
}

export default function Home() {
  const [wallWidth, setWallWidth] = useState(360);
  const [wallHeight, setWallHeight] = useState(240);
  const [referenceWidth, setReferenceWidth] = useState(100);
  const [referenceHeight, setReferenceHeight] = useState(100);
  const [background, setBackground] = useState<string | null>(null);
  const [uncroppedBackground, setUncroppedBackground] = useState<string | null>(null);
  const [uncroppedWallWidth, setUncroppedWallWidth] = useState(360);
  const [uncroppedWallHeight, setUncroppedWallHeight] = useState(240);
  const [sourceBackground, setSourceBackground] = useState<string | null>(null);
  const [backgroundName, setBackgroundName] = useState("");
  const [sourceAspect, setSourceAspect] = useState(1.5);
  const [sourceAlreadyStraight, setSourceAlreadyStraight] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [backgroundCropping, setBackgroundCropping] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect>({ left: 0, top: 0, right: 100, bottom: 100 });
  const [appliedCropRect, setAppliedCropRect] = useState<CropRect>({ left: 0, top: 0, right: 100, bottom: 100 });
  const [activeCorner, setActiveCorner] = useState<CornerName | null>(null);
  const [corners, setCorners] = useState<Corners>({ tl: { x: 4, y: 5 }, tr: { x: 96, y: 5 }, br: { x: 96, y: 95 }, bl: { x: 4, y: 95 } });
  const [posters, setPosters] = useState<Poster[]>(INITIAL_POSTERS);
  const [postersLocked, setPostersLocked] = useState(false);
  const [artwork, setArtwork] = useState<string | null>(createSampleArtwork);
  const [artworkName, setArtworkName] = useState(SAMPLE_ARTWORK_NAME);
  const [artworkScale, setArtworkScale] = useState(58);
  const [artworkX, setArtworkX] = useState(50);
  const [artworkY, setArtworkY] = useState(48);
  const [artworkLockedToPosters, setArtworkLockedToPosters] = useState(false);
  const [artworkRotation, setArtworkRotation] = useState(0);
  const [artworkCrop, setArtworkCrop] = useState<CropRect>({ left: 0, top: 0, right: 100, bottom: 100 });
  const [artworkBrightness, setArtworkBrightness] = useState(100);
  const [artworkContrast, setArtworkContrast] = useState(100);
  const [artworkSaturation, setArtworkSaturation] = useState(100);
  const [artworkHue, setArtworkHue] = useState(0);
  const [artworkEditMode, setArtworkEditMode] = useState<"transform" | "crop">("transform");
  const [selectedId, setSelectedId] = useState(1);
  const [mode, setMode] = useState<"poster" | "image">("poster");
  const [zoom, setZoom] = useState(78);
  const [notice, setNotice] = useState("Your photos stay on this device");
  const canvasRef = useRef<HTMLDivElement>(null);
  const canvasWrapRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  const gestureScaleRef = useRef(1);
  const webkitGestureActiveRef = useRef(false);
  const dragRef = useRef<DragState | null>(null);
  const cornerDragRef = useRef<CornerName | null>(null);
  const cropDragRef = useRef<CropEdge | null>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const sourceImageRef = useRef<HTMLImageElement | null>(null);
  const loadedRef = useRef(false);

  const selected = useMemo(() => posters.find((poster) => poster.id === selectedId), [posters, selectedId]);

  const projectState = useMemo<ProjectState>(() => ({ version: PROJECT_VERSION, wallWidth, wallHeight, referenceWidth, referenceHeight, background, uncroppedBackground, uncroppedWallWidth, uncroppedWallHeight, sourceBackground, backgroundName, sourceAspect, sourceAlreadyStraight, corners, posters, postersLocked, selectedId, artwork, artworkName, artworkScale, artworkX, artworkY, artworkLockedToPosters, artworkRotation, artworkCrop, artworkBrightness, artworkContrast, artworkSaturation, artworkHue, cropRect, appliedCropRect }), [wallWidth, wallHeight, referenceWidth, referenceHeight, background, uncroppedBackground, uncroppedWallWidth, uncroppedWallHeight, sourceBackground, backgroundName, sourceAspect, sourceAlreadyStraight, corners, posters, postersLocked, selectedId, artwork, artworkName, artworkScale, artworkX, artworkY, artworkLockedToPosters, artworkRotation, artworkCrop, artworkBrightness, artworkContrast, artworkSaturation, artworkHue, cropRect, appliedCropRect]);
  const historyRef = useRef<ProjectState[]>([projectState]);
  const historyIndexRef = useRef(0);
  const applyingHistoryRef = useRef(false);
  const [historyStatus, setHistoryStatus] = useState({ canUndo: false, canRedo: false });

  const applyProject = (project: ProjectState) => {
    setWallWidth(project.wallWidth); setWallHeight(project.wallHeight);
    setReferenceWidth(project.referenceWidth ?? 100); setReferenceHeight(project.referenceHeight ?? 100);
    setBackground(project.background); setSourceBackground(project.sourceBackground);
    setUncroppedBackground(project.uncroppedBackground ?? project.background);
    setUncroppedWallWidth(project.uncroppedWallWidth ?? project.wallWidth); setUncroppedWallHeight(project.uncroppedWallHeight ?? project.wallHeight);
    setBackgroundName(project.backgroundName); setSourceAspect(project.sourceAspect); setSourceAlreadyStraight(project.sourceAlreadyStraight ?? false);
    setCorners(project.corners); setPosters(project.posters.map((poster) => ({ ...poster, borderColor: poster.borderColor ?? "#f7f2e9", borderWidth: poster.borderWidth ?? 2 }))); setPostersLocked(project.postersLocked ?? false); setSelectedId(project.selectedId);
    setArtwork(project.artwork); setArtworkName(project.artworkName);
    setArtworkScale(project.artworkScale); setArtworkX(project.artworkX); setArtworkY(project.artworkY);
    setArtworkLockedToPosters(project.artworkLockedToPosters ?? false);
    setArtworkRotation(project.artworkRotation ?? 0); setArtworkCrop(project.artworkCrop ?? { left: 0, top: 0, right: 100, bottom: 100 });
    setArtworkBrightness(project.artworkBrightness ?? 100); setArtworkContrast(project.artworkContrast ?? 100);
    setArtworkSaturation(project.artworkSaturation ?? 100); setArtworkHue(project.artworkHue ?? 0);
    const savedCrop = project.appliedCropRect ?? { left: 0, top: 0, right: 100, bottom: 100 };
    setCropRect(savedCrop); setAppliedCropRect(savedCrop); setCalibrating(false); setBackgroundCropping(false); setMode("poster"); setArtworkEditMode("transform");
  };

  useEffect(() => {
    loadLocalProject().then((savedProject) => {
      if (savedProject) {
        const project = migrateProject(savedProject);
        historyRef.current = [project]; historyIndexRef.current = 0; applyingHistoryRef.current = true;
        applyProject(project); setNotice(savedProject.version < PROJECT_VERSION ? "Project restored with sample shared artwork" : "Project restored from this device");
      }
      loadedRef.current = true;
    });
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    const timeout = window.setTimeout(() => {
      if (applyingHistoryRef.current) {
        applyingHistoryRef.current = false;
      } else {
        const current = historyRef.current[historyIndexRef.current];
        if (JSON.stringify(current) !== JSON.stringify(projectState)) {
          const next = [...historyRef.current.slice(0, historyIndexRef.current + 1), projectState].slice(-50);
          historyRef.current = next;
          historyIndexRef.current = next.length - 1;
          setHistoryStatus({ canUndo: historyIndexRef.current > 0, canRedo: false });
        }
      }
      saveLocalProject(projectState).then(() => setNotice("Saved on this device"));
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [projectState]);

  const stepHistory = (direction: -1 | 1) => {
    const nextIndex = historyIndexRef.current + direction;
    if (nextIndex < 0 || nextIndex >= historyRef.current.length) return;
    historyIndexRef.current = nextIndex;
    applyingHistoryRef.current = true;
    applyProject(historyRef.current[nextIndex]);
    setHistoryStatus({ canUndo: nextIndex > 0, canRedo: nextIndex < historyRef.current.length - 1 });
    setNotice(direction < 0 ? "Undid last change" : "Redid change");
  };

  useEffect(() => {
    if (!sourceBackground) return;
    const image = new Image();
    image.onload = () => { sourceImageRef.current = image; };
    image.src = sourceBackground;
  }, [sourceBackground]);

  useEffect(() => {
    const image = sourceImageRef.current;
    if (!activeCorner || !image || !loupeRef.current) return;
    const canvas = loupeRef.current;
    const context = canvas.getContext("2d")!;
    const point = corners[activeCorner];
    const cropSize = Math.min(image.width, image.height) / 8;
    context.drawImage(image, point.x / 100 * image.width - cropSize / 2, point.y / 100 * image.height - cropSize / 2, cropSize, cropSize, 0, 0, canvas.width, canvas.height);
  }, [activeCorner, corners, sourceBackground]);

  const readImageFile = (file: File, onLoad: (url: string, name: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => onLoad(String(reader.result), file.name);
    reader.readAsDataURL(file);
  };

  const readImage = (event: ChangeEvent<HTMLInputElement>, onLoad: (url: string, name: string) => void) => {
    const file = event.target.files?.[0];
    if (!file) return;
    readImageFile(file, onLoad);
    event.target.value = "";
  };

  const loadArtwork = (url: string, name: string) => {
    setArtwork(url); setArtworkName(name);
    setArtworkScale(58); setArtworkX(50); setArtworkY(48); setMode("image");
    setArtworkRotation(0); setArtworkCrop({ left: 0, top: 0, right: 100, bottom: 100 });
    setArtworkBrightness(100); setArtworkContrast(100); setArtworkSaturation(100); setArtworkHue(0); setArtworkEditMode("transform");
    setNotice("Shared artwork ready — drag it on the wall");
  };

  const dropArtwork = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file?.type.startsWith("image/")) readImageFile(file, loadArtwork);
  };

  const loadWallPhoto = (url: string, name: string) => {
    const image = new Image();
    image.onload = () => {
      sourceImageRef.current = image;
      setSourceAspect(image.width / image.height);
      setSourceBackground(url);
      setBackground(url);
      setUncroppedBackground(null);
      setAppliedCropRect({ left: 0, top: 0, right: 100, bottom: 100 });
      setBackgroundName(name);
      setCorners({ tl: { x: 4, y: 5 }, tr: { x: 96, y: 5 }, br: { x: 96, y: 95 }, bl: { x: 4, y: 95 } });
      setCalibrating(true);
      setNotice("Drag the four pins to mark the known rectangle");
    };
    image.src = url;
  };

  const addPoster = () => {
    const id = Math.max(0, ...posters.map((poster) => poster.id)) + 1;
    const template = posters.reduce<Poster | null>((latest, poster) => !latest || poster.id > latest.id ? poster : latest, null);
    const width = template?.width ?? 40;
    const height = template?.height ?? 50;
    const poster: Poster = {
      id, name: `Poster ${String(id).padStart(2, "0")}`, width, height,
      x: Math.max(0, (wallWidth - width) / 2), y: Math.max(0, (wallHeight - height) / 2),
      color: template?.color ?? (id % 2 ? "sun" : "split"),
      borderColor: template?.borderColor ?? "#f7f2e9", borderWidth: template?.borderWidth ?? 2,
    };
    setPosters((current) => [...current, poster]);
    setSelectedId(id);
    setMode("poster");
  };

  const removeSelected = () => {
    if (!selected) return;
    const remaining = posters.filter((poster) => poster.id !== selected.id);
    setPosters(remaining);
    setSelectedId(remaining[0]?.id ?? 0);
  };

  const beginDrag = (event: PointerEvent<HTMLDivElement>, poster: Poster) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(poster.id);
    if (postersLocked && !artwork) return;
    const kind = (mode === "image" || postersLocked) && artwork ? "image" : "poster";
    if (postersLocked && mode === "poster") {
      setMode("image");
      setArtworkEditMode("transform");
      setNotice("Posters locked — moving shared artwork");
    }
    dragRef.current = {
      id: poster.id, kind, startX: event.clientX, startY: event.clientY,
      originX: kind === "poster" ? poster.x : artworkX,
      originY: kind === "poster" ? poster.y : artworkY,
      startWidth: kind === "poster" ? poster.width : undefined,
      startHeight: kind === "poster" ? poster.height : undefined,
      originArtworkX: artworkX, originArtworkY: artworkY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const clearCanvasSelection = (event: PointerEvent<HTMLDivElement>) => {
    if (calibrating || backgroundCropping) return;
    const target = event.target as HTMLElement;
    if (target.closest(".poster-frame,.artwork-layer")) return;
    setSelectedId(0);
    setMode("poster");
  };

  const beginArtworkDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { id: 0, kind: "image", startX: event.clientX, startY: event.clientY, originX: artworkX, originY: artworkY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const beginArtworkResize = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const edge = event.currentTarget.dataset.edge as ArtworkEdge;
    const layer = event.currentTarget.parentElement as HTMLDivElement;
    dragRef.current = {
      id: 0, kind: "image-resize", edge,
      startX: event.clientX, startY: event.clientY,
      originX: artworkX, originY: artworkY,
      startWidth: layer.offsetWidth, startHeight: layer.offsetHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const beginArtworkCrop = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const edge = event.currentTarget.dataset.edge as ArtworkEdge;
    const layer = event.currentTarget.closest(".artwork-layer") as HTMLDivElement;
    dragRef.current = {
      id: 0, kind: "image-crop", edge,
      startX: event.clientX, startY: event.clientY,
      originX: artworkX, originY: artworkY,
      startWidth: layer.offsetWidth, startHeight: layer.offsetHeight,
      cropOrigin: artworkCrop,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const continueDrag = (event: PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cropEdge = cropDragRef.current;
    if (cropEdge) {
      const x = clamp((event.clientX - rect.left) / rect.width * 100, 0, 100);
      const y = clamp((event.clientY - rect.top) / rect.height * 100, 0, 100);
      setCropRect((current) => ({
        left: cropEdge === "left" ? Math.min(x, current.right - 2) : current.left,
        right: cropEdge === "right" ? Math.max(x, current.left + 2) : current.right,
        top: cropEdge === "top" ? Math.min(y, current.bottom - 2) : current.top,
        bottom: cropEdge === "bottom" ? Math.max(y, current.top + 2) : current.bottom,
      }));
      return;
    }
    const corner = cornerDragRef.current;
    if (corner) {
      const x = clamp((event.clientX - rect.left) / rect.width * 100, 0, 100);
      const y = clamp((event.clientY - rect.top) / rect.height * 100, 0, 100);
      setCorners((current) => ({ ...current, [corner]: sourceAlreadyStraight && corner === "tl" ? { x: Math.min(x, current.br.x - 1), y: Math.min(y, current.br.y - 1) } : sourceAlreadyStraight && corner === "br" ? { x: Math.max(x, current.tl.x + 1), y: Math.max(y, current.tl.y + 1) } : { x, y } }));
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const angle = artworkRotation * Math.PI / 180;
    const localDx = dx * Math.cos(angle) + dy * Math.sin(angle);
    const localDy = -dx * Math.sin(angle) + dy * Math.cos(angle);
    if (drag.kind === "image-crop") {
      const edge = drag.edge!;
      const origin = drag.cropOrigin!;
      const xDelta = localDx / drag.startWidth! * 100;
      const yDelta = localDy / drag.startHeight! * 100;
      setArtworkCrop({
        left: edge === "left" ? clamp(origin.left + xDelta, 0, origin.right - 2) : origin.left,
        right: edge === "right" ? clamp(origin.right + xDelta, origin.left + 2, 100) : origin.right,
        top: edge === "top" ? clamp(origin.top + yDelta, 0, origin.bottom - 2) : origin.top,
        bottom: edge === "bottom" ? clamp(origin.bottom + yDelta, origin.top + 2, 100) : origin.bottom,
      });
      return;
    }
    if (drag.kind === "image-resize") {
      const edge = drag.edge!;
      const startWidth = drag.startWidth!;
      const startHeight = drag.startHeight!;
      if (edge === "left" || edge === "right") {
        const direction = edge === "right" ? 1 : -1;
        const nextWidth = clamp(startWidth + direction * localDx, rect.width * .05, rect.width * 3);
        setArtworkScale(nextWidth / rect.width * 100);
        const localShift = direction * (nextWidth - startWidth) / 2;
        setArtworkX(drag.originX + localShift * Math.cos(angle) / rect.width * 100);
        setArtworkY(drag.originY + localShift * Math.sin(angle) / rect.height * 100);
      } else {
        const direction = edge === "bottom" ? 1 : -1;
        const aspect = startWidth / startHeight;
        const nextHeight = clamp(startHeight + direction * localDy, rect.width * .05 / aspect, rect.width * 3 / aspect);
        setArtworkScale(nextHeight * aspect / rect.width * 100);
        const localShift = direction * (nextHeight - startHeight) / 2;
        setArtworkX(drag.originX - localShift * Math.sin(angle) / rect.width * 100);
        setArtworkY(drag.originY + localShift * Math.cos(angle) / rect.height * 100);
      }
      return;
    }
    if (drag.kind === "image") {
      setArtworkX(clamp(drag.originX + dx / rect.width * 100, -50, 150));
      setArtworkY(clamp(drag.originY + dy / rect.height * 100, -50, 150));
      return;
    }
    const nextX = clamp(drag.originX + dx / rect.width * wallWidth, 0, Math.max(0, wallWidth - drag.startWidth!));
    const nextY = clamp(drag.originY + dy / rect.height * wallHeight, 0, Math.max(0, wallHeight - drag.startHeight!));
    setPosters((current) => current.map((poster) => poster.id === drag.id ? { ...poster, x: nextX, y: nextY } : poster));
    if (artworkLockedToPosters && artwork) {
      setArtworkX(clamp(drag.originArtworkX! + (nextX - drag.originX) / wallWidth * 100, -50, 150));
      setArtworkY(clamp(drag.originArtworkY! + (nextY - drag.originY) / wallHeight * 100, -50, 150));
    }
  };

  const endDrag = () => { dragRef.current = null; cornerDragRef.current = null; cropDragRef.current = null; setActiveCorner(null); };

  const artworkFilter = `brightness(${artworkBrightness}%) contrast(${artworkContrast}%) saturate(${artworkSaturation}%) hue-rotate(${artworkHue}deg)`;

  const beginCornerDrag = (event: PointerEvent<HTMLButtonElement>, corner: CornerName) => {
    event.preventDefault();
    event.stopPropagation();
    cornerDragRef.current = corner;
    setActiveCorner(corner);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const beginCropDrag = (event: PointerEvent<HTMLButtonElement>, edge: CropEdge) => {
    event.preventDefault();
    event.stopPropagation();
    cropDragRef.current = edge;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  useEffect(() => {
    const nudgeSelection = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input,button,textarea,select,[contenteditable=true]")) return;
      const distance = event.shiftKey ? 5 : 1;
      const delta: Record<string, [number, number]> = { ArrowLeft: [-distance, 0], ArrowRight: [distance, 0], ArrowUp: [0, -distance], ArrowDown: [0, distance] };
      if (!delta[event.key]) return;
      const [dx, dy] = delta[event.key];
      if (mode === "image" && artwork) {
        event.preventDefault();
        setArtworkX((current) => clamp(current + dx / wallWidth * 100, -50, 150));
        setArtworkY((current) => clamp(current + dy / wallHeight * 100, -50, 150));
      } else if (mode === "poster" && selected && !postersLocked) {
        event.preventDefault();
        const nextX = clamp(selected.x + dx, 0, Math.max(0, wallWidth - selected.width));
        const nextY = clamp(selected.y + dy, 0, Math.max(0, wallHeight - selected.height));
        setPosters((current) => current.map((item) => item.id === selected.id ? { ...item, x: nextX, y: nextY } : item));
        if (artworkLockedToPosters && artwork) {
          setArtworkX((current) => clamp(current + (nextX - selected.x) / wallWidth * 100, -50, 150));
          setArtworkY((current) => clamp(current + (nextY - selected.y) / wallHeight * 100, -50, 150));
        }
      }
    };
    window.addEventListener("keydown", nudgeSelection);
    return () => window.removeEventListener("keydown", nudgeSelection);
  }, [artwork, artworkLockedToPosters, mode, postersLocked, selected, wallHeight, wallWidth]);

  useEffect(() => { zoomRef.current = zoom; }, [zoom]);

  useEffect(() => {
    const container = canvasWrapRef.current;
    if (!container) return;
    const zoomAt = (factor: number, clientX: number, clientY: number) => {
      const current = zoomRef.current;
      const next = clamp(Math.round(current * factor), 45, 1000);
      if (next === current) return;
      const bounds = container.getBoundingClientRect();
      const pointerX = clientX ? clientX - bounds.left : bounds.width / 2;
      const pointerY = clientY ? clientY - bounds.top : bounds.height / 2;
      const xRatio = (container.scrollLeft + pointerX) / container.scrollWidth;
      const yRatio = (container.scrollTop + pointerY) / container.scrollHeight;
      zoomRef.current = next;
      setZoom(next);
      requestAnimationFrame(() => {
        container.scrollLeft = xRatio * container.scrollWidth - pointerX;
        container.scrollTop = yRatio * container.scrollHeight - pointerY;
      });
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || webkitGestureActiveRef.current) return;
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * .01), event.clientX, event.clientY);
    };
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      webkitGestureActiveRef.current = true;
      gestureScaleRef.current = (event as WebKitGestureEvent).scale || 1;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as WebKitGestureEvent;
      const scale = gesture.scale || 1;
      zoomAt(scale / gestureScaleRef.current, gesture.clientX, gesture.clientY);
      gestureScaleRef.current = scale;
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      webkitGestureActiveRef.current = false;
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("gesturestart", onGestureStart, { passive: false });
    container.addEventListener("gesturechange", onGestureChange, { passive: false });
    container.addEventListener("gestureend", onGestureEnd, { passive: false });
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("gesturestart", onGestureStart);
      container.removeEventListener("gesturechange", onGestureChange);
      container.removeEventListener("gestureend", onGestureEnd);
    };
  }, []);

  const fitPoster = (poster: Poster, patch: Partial<Poster>) => {
    const next = { ...poster, ...patch };
    next.width = clamp(next.width, 5, wallWidth);
    next.height = clamp(next.height, 5, wallHeight);
    next.borderWidth = clamp(next.borderWidth, 0, Math.min(next.width, next.height) / 2);
    next.x = clamp(next.x, 0, Math.max(0, wallWidth - next.width));
    next.y = clamp(next.y, 0, Math.max(0, wallHeight - next.height));
    setPosters((current) => current.map((item) => item.id === poster.id ? next : item));
  };

  const applySizeToAll = (poster: Poster) => {
    setPosters((current) => current.map((item) => ({
      ...item, width: poster.width, height: poster.height,
      borderWidth: Math.min(item.borderWidth, poster.width / 2, poster.height / 2),
      x: clamp(item.x, 0, Math.max(0, wallWidth - poster.width)),
      y: clamp(item.y, 0, Math.max(0, wallHeight - poster.height)),
    })));
    setNotice("Poster size applied to all");
  };

  const applyBorderToAll = (poster: Poster) => {
    setPosters((current) => current.map((item) => ({ ...item, borderColor: poster.borderColor, borderWidth: poster.borderWidth })));
    setNotice("Poster border applied to all");
  };

  const loadCanvasImage = (src: string) => new Promise<HTMLImageElement>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.src = src;
  });

  const straightenWall = async () => {
    if (!sourceBackground) return;
    const image = await loadCanvasImage(sourceBackground);
    if (sourceAlreadyStraight) {
      const markerWidth = Math.abs(corners.br.x - corners.tl.x) / 100 * image.width;
      const markerHeight = Math.abs(corners.br.y - corners.tl.y) / 100 * image.height;
      const pixelsPerCm = (markerWidth / referenceWidth + markerHeight / referenceHeight) / 2;
      const nextWallWidth = Math.round(image.width / pixelsPerCm * 10) / 10;
      const nextWallHeight = Math.round(image.height / pixelsPerCm * 10) / 10;
      setPosters((current) => current.map((poster) => ({ ...poster, x: poster.x / wallWidth * nextWallWidth, y: poster.y / wallHeight * nextWallHeight })));
      setWallWidth(nextWallWidth); setWallHeight(nextWallHeight);
      setBackground(sourceBackground); setUncroppedBackground(sourceBackground);
      setUncroppedWallWidth(nextWallWidth); setUncroppedWallHeight(nextWallHeight);
      setCropRect({ left: 0, top: 0, right: 100, bottom: 100 });
      setAppliedCropRect({ left: 0, top: 0, right: 100, bottom: 100 });
      setCalibrating(false); setMode("poster");
      setNotice("Photo scale set without perspective correction");
      return;
    }
    const source: Corners = {
      tl: { x: corners.tl.x / 100 * image.width, y: corners.tl.y / 100 * image.height },
      tr: { x: corners.tr.x / 100 * image.width, y: corners.tr.y / 100 * image.height },
      br: { x: corners.br.x / 100 * image.width, y: corners.br.y / 100 * image.height },
      bl: { x: corners.bl.x / 100 * image.width, y: corners.bl.y / 100 * image.height },
    };
    const pairs = [
      [source.tl, { x: 0, y: 0 }], [source.tr, { x: referenceWidth, y: 0 }],
      [source.br, { x: referenceWidth, y: referenceHeight }], [source.bl, { x: 0, y: referenceHeight }],
    ] as const;
    const matrix: number[][] = [];
    pairs.forEach(([from, to]) => {
      matrix.push([from.x, from.y, 1, 0, 0, 0, -to.x * from.x, -to.x * from.y, to.x]);
      matrix.push([0, 0, 0, from.x, from.y, 1, -to.y * from.x, -to.y * from.y, to.y]);
    });
    for (let column = 0; column < 8; column++) {
      let pivot = column;
      for (let row = column + 1; row < 8; row++) if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
      [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
      const divisor = matrix[column][column];
      for (let cell = column; cell < 9; cell++) matrix[column][cell] /= divisor;
      for (let row = 0; row < 8; row++) {
        if (row === column) continue;
        const factor = matrix[row][column];
        for (let cell = column; cell < 9; cell++) matrix[row][cell] -= factor * matrix[column][cell];
      }
    }
    const h = matrix.map((row) => row[8]);
    const project = (point: Point): Point => {
      const denominator = h[6] * point.x + h[7] * point.y + 1;
      return { x: (h[0] * point.x + h[1] * point.y + h[2]) / denominator, y: (h[3] * point.x + h[4] * point.y + h[5]) / denominator };
    };
    const imageBounds = [project({ x: 0, y: 0 }), project({ x: image.width, y: 0 }), project({ x: image.width, y: image.height }), project({ x: 0, y: image.height })];
    const minX = Math.min(...imageBounds.map((point) => point.x)), maxX = Math.max(...imageBounds.map((point) => point.x));
    const minY = Math.min(...imageBounds.map((point) => point.y)), maxY = Math.max(...imageBounds.map((point) => point.y));
    const correctedWidth = maxX - minX, correctedHeight = maxY - minY;
    const pixelsPerCm = Math.min(5, 1800 / Math.max(correctedWidth, correctedHeight));
    const width = Math.max(1, Math.round(correctedWidth * pixelsPerCm));
    const height = Math.max(1, Math.round(correctedHeight * pixelsPerCm));
    const toCanvas = (point: Point): Point => ({ x: (point.x - minX) * pixelsPerCm, y: (point.y - minY) * pixelsPerCm });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    const triangle = (s0: Point, s1: Point, s2: Point, d0: Point, d1: Point, d2: Point) => {
      const denominator = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
      const a = (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denominator;
      const b = (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denominator;
      const c = (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denominator;
      const d = (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denominator;
      const e = (d0.x * (s1.x * s2.y - s2.x * s1.y) + d1.x * (s2.x * s0.y - s0.x * s2.y) + d2.x * (s0.x * s1.y - s1.x * s0.y)) / denominator;
      const f = (d0.y * (s1.x * s2.y - s2.x * s1.y) + d1.y * (s2.x * s0.y - s0.x * s2.y) + d2.y * (s0.x * s1.y - s1.x * s0.y)) / denominator;
      const center = { x: (d0.x + d1.x + d2.x) / 3, y: (d0.y + d1.y + d2.y) / 3 };
      const expand = (point: Point) => {
        const dx = point.x - center.x, dy = point.y - center.y;
        const length = Math.hypot(dx, dy);
        return { x: point.x + dx / length * 1.1, y: point.y + dy / length * 1.1 };
      };
      const c0 = expand(d0), c1 = expand(d1), c2 = expand(d2);
      context.save();
      context.beginPath();
      context.moveTo(c0.x, c0.y);
      context.lineTo(c1.x, c1.y);
      context.lineTo(c2.x, c2.y);
      context.closePath();
      context.clip();
      context.setTransform(a, b, c, d, e, f);
      context.drawImage(image, 0, 0);
      context.restore();
    };
    const cells = 32;
    for (let row = 0; row < cells; row++) {
      for (let column = 0; column < cells; column++) {
        const u0 = column / cells, u1 = (column + 1) / cells;
        const v0 = row / cells, v1 = (row + 1) / cells;
        const s00 = { x: u0 * image.width, y: v0 * image.height }, s10 = { x: u1 * image.width, y: v0 * image.height };
        const s11 = { x: u1 * image.width, y: v1 * image.height }, s01 = { x: u0 * image.width, y: v1 * image.height };
        const d00 = toCanvas(project(s00)), d10 = toCanvas(project(s10)), d11 = toCanvas(project(s11)), d01 = toCanvas(project(s01));
        triangle(s00, s10, s11, d00, d10, d11);
        triangle(s00, s11, s01, d00, d11, d01);
      }
    }
    const nextWallWidth = Math.round(correctedWidth * 10) / 10;
    const nextWallHeight = Math.round(correctedHeight * 10) / 10;
    setPosters((current) => current.map((poster) => ({ ...poster, x: poster.x / wallWidth * nextWallWidth, y: poster.y / wallHeight * nextWallHeight })));
    setWallWidth(nextWallWidth);
    setWallHeight(nextWallHeight);
    const correctedBackground = canvas.toDataURL("image/jpeg", .92);
    setBackground(correctedBackground);
    setUncroppedBackground(correctedBackground);
    setUncroppedWallWidth(nextWallWidth); setUncroppedWallHeight(nextWallHeight);
    setCropRect({ left: 0, top: 0, right: 100, bottom: 100 });
    setAppliedCropRect({ left: 0, top: 0, right: 100, bottom: 100 });
    setCalibrating(false);
    setMode("poster");
    setNotice("Photo straightened and scaled from the reference");
  };

  const edgeStyle = (a: Point, b: Point) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const scaledY = dy / sourceAspect;
    return { left: `${a.x}%`, top: `${a.y}%`, width: `${Math.hypot(dx, scaledY)}%`, transform: `rotate(${Math.atan2(scaledY, dx)}rad)` };
  };

  const calibrationCorners: Corners = sourceAlreadyStraight ? {
    tl: corners.tl,
    tr: { x: corners.br.x, y: corners.tl.y },
    br: corners.br,
    bl: { x: corners.tl.x, y: corners.br.y },
  } : corners;

  const applyBackgroundCrop = async () => {
    if (!uncroppedBackground) return;
    const image = await loadCanvasImage(uncroppedBackground);
    const sx = cropRect.left / 100 * image.width, sy = cropRect.top / 100 * image.height;
    const sw = (cropRect.right - cropRect.left) / 100 * image.width, sh = (cropRect.bottom - cropRect.top) / 100 * image.height;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw); canvas.height = Math.round(sh);
    canvas.getContext("2d")!.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const widthFraction = (cropRect.right - cropRect.left) / 100;
    const heightFraction = (cropRect.bottom - cropRect.top) / 100;
    const previousWidthFraction = (appliedCropRect.right - appliedCropRect.left) / 100;
    const nextWidth = uncroppedWallWidth * widthFraction, nextHeight = uncroppedWallHeight * heightFraction;
    setPosters((current) => current.map((poster) => {
      const fullX = poster.x + uncroppedWallWidth * appliedCropRect.left / 100;
      const fullY = poster.y + uncroppedWallHeight * appliedCropRect.top / 100;
      return { ...poster, x: fullX - uncroppedWallWidth * cropRect.left / 100, y: fullY - uncroppedWallHeight * cropRect.top / 100 };
    }));
    const fullArtworkX = appliedCropRect.left + artworkX / 100 * (appliedCropRect.right - appliedCropRect.left);
    const fullArtworkY = appliedCropRect.top + artworkY / 100 * (appliedCropRect.bottom - appliedCropRect.top);
    setArtworkX((fullArtworkX - cropRect.left) / (cropRect.right - cropRect.left) * 100);
    setArtworkY((fullArtworkY - cropRect.top) / (cropRect.bottom - cropRect.top) * 100);
    setArtworkScale(artworkScale * previousWidthFraction / widthFraction);
    setWallWidth(nextWidth); setWallHeight(nextHeight);
    setBackground(canvas.toDataURL("image/jpeg", .92));
    setAppliedCropRect(cropRect);
    setBackgroundCropping(false);
    setNotice("Background crop applied");
  };

  const startBackgroundCrop = () => {
    setCropRect(appliedCropRect);
    setBackgroundCropping(true);
    setNotice("Drag any crop edge outward or inward");
  };

  const arrange = (action: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "hspace" | "vspace") => {
    if (posters.length < 2) return;
    const left = Math.min(...posters.map((poster) => poster.x));
    const right = Math.max(...posters.map((poster) => poster.x + poster.width));
    const top = Math.min(...posters.map((poster) => poster.y));
    const bottom = Math.max(...posters.map((poster) => poster.y + poster.height));
    if (action === "hspace") {
      const sorted = [...posters].sort((a, b) => a.x - b.x);
      const gap = (right - left - sorted.reduce((sum, poster) => sum + poster.width, 0)) / (sorted.length - 1);
      let cursor = left;
      const positions = new Map<number, number>();
      sorted.forEach((poster) => { positions.set(poster.id, cursor); cursor += poster.width + gap; });
      setPosters((current) => current.map((poster) => ({ ...poster, x: positions.get(poster.id)! })));
    } else if (action === "vspace") {
      const sorted = [...posters].sort((a, b) => a.y - b.y);
      const gap = (bottom - top - sorted.reduce((sum, poster) => sum + poster.height, 0)) / (sorted.length - 1);
      let cursor = top;
      const positions = new Map<number, number>();
      sorted.forEach((poster) => { positions.set(poster.id, cursor); cursor += poster.height + gap; });
      setPosters((current) => current.map((poster) => ({ ...poster, y: positions.get(poster.id)! })));
    } else {
      setPosters((current) => current.map((poster) => ({
        ...poster,
        x: action === "left" ? left : action === "hcenter" ? (left + right - poster.width) / 2 : action === "right" ? right - poster.width : poster.x,
        y: action === "top" ? top : action === "vcenter" ? (top + bottom - poster.height) / 2 : action === "bottom" ? bottom - poster.height : poster.y,
      })));
    }
    setNotice(action.endsWith("space") ? "Posters evenly distributed" : "Posters aligned");
  };

  const exportPosterCutouts = async () => {
    const sharedImage = artwork ? await loadCanvasImage(artwork) : null;
    const artworkWidthCm = artworkScale / 100 * wallWidth;
    const nativePixelsPerCm = sharedImage ? sharedImage.width / artworkWidthCm : 300 / 2.54;
    const files: Record<string, Uint8Array> = {};
    for (const poster of posters) {
      const dimensionLimit = 8192 / Math.max(poster.width, poster.height);
      const areaLimit = Math.sqrt(64_000_000 / (poster.width * poster.height));
      const pixelsPerCm = Math.min(nativePixelsPerCm, dimensionLimit, areaLimit);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(poster.width * pixelsPerCm));
      canvas.height = Math.max(1, Math.round(poster.height * pixelsPerCm));
      const context = canvas.getContext("2d")!;
      const w = canvas.width;
      const h = canvas.height;
      const exportBorder = poster.borderWidth * pixelsPerCm;
      context.save();
      context.fillStyle = poster.borderColor;
      context.fillRect(0, 0, w, h);
      context.beginPath();
      context.rect(exportBorder, exportBorder, Math.max(0, w - exportBorder * 2), Math.max(0, h - exportBorder * 2));
      context.clip();
      if (sharedImage) {
        const sharedWidth = artworkWidthCm * pixelsPerCm;
        const sharedHeight = sharedWidth * sharedImage.height / sharedImage.width;
        const sharedCenterX = (artworkX / 100 * wallWidth - poster.x) * pixelsPerCm;
        const sharedCenterY = (artworkY / 100 * wallHeight - poster.y) * pixelsPerCm;
        context.filter = artworkFilter;
        context.translate(sharedCenterX, sharedCenterY);
        context.rotate(artworkRotation * Math.PI / 180);
        context.beginPath();
        context.rect(-sharedWidth / 2 + artworkCrop.left / 100 * sharedWidth, -sharedHeight / 2 + artworkCrop.top / 100 * sharedHeight, (artworkCrop.right - artworkCrop.left) / 100 * sharedWidth, (artworkCrop.bottom - artworkCrop.top) / 100 * sharedHeight);
        context.clip();
        context.drawImage(sharedImage, -sharedWidth / 2, -sharedHeight / 2, sharedWidth, sharedHeight);
      } else {
        context.fillStyle = poster.color === "sun" ? "#f3d85d" : "#d95a39";
        context.fillRect(0, 0, w, h);
      }
      context.restore();
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/png"));
      const safeName = poster.name.trim().replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || `poster-${poster.id}`;
      files[`${safeName}-${poster.width}x${poster.height}cm.png`] = new Uint8Array(await blob.arrayBuffer());
    }
    const archive = zipSync(files, { level: 0 });
    const link = document.createElement("a");
    link.download = "wallspace-poster-cutouts.zip";
    link.href = URL.createObjectURL(new Blob([archive], { type: "application/zip" }));
    link.click();
    URL.revokeObjectURL(link.href);
    setNotice(`${posters.length} high-resolution poster PNG${posters.length === 1 ? "" : "s"} exported`);
  };

  const exportProject = () => {
    const blob = new Blob([JSON.stringify(projectState)], { type: "application/json" });
    const link = document.createElement("a");
    link.download = "wallspace-project.wallspace";
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
    setNotice("Portable project exported");
  };

  const importProject = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const project = JSON.parse(String(reader.result)) as ProjectState;
      historyRef.current = [project]; historyIndexRef.current = 0; applyingHistoryRef.current = true;
      setHistoryStatus({ canUndo: false, canRedo: false });
      applyProject(project);
      loadedRef.current = true;
      saveLocalProject(project);
      setNotice("Project imported and saved");
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">mm</div>
        <div><h1>Wallspace</h1><p>Poster layout studio</p></div>
        <div className="header-actions"><span className="saved-state">● {notice}</span><div className="history-actions"><button aria-label="Undo last change" disabled={!historyStatus.canUndo} onClick={() => stepHistory(-1)}>↶</button><button aria-label="Redo last change" disabled={!historyStatus.canRedo} onClick={() => stepHistory(1)}>↷</button></div><label className="header-file"><input aria-label="Import Wallspace project" type="file" accept=".wallspace,application/json" onChange={importProject} />Import</label><button className="secondary" onClick={exportProject}>Save project</button><button className="primary-small" onClick={exportPosterCutouts}>Export poster PNGs</button></div>
      </header>

      <section className="studio">
        <aside className="left-panel panel">
          <p className="eyebrow">1 · Photo & scale</p><h2>Set the scene</h2>
          <p className="muted">Upload the room photo, then mark any rectangle on the wall whose real size you know—a door, frame, window, or measured tape outline.</p>
          <label className={`upload-card ${background ? "has-file" : ""}`}>
            <input aria-label="Upload wall photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => readImage(event, loadWallPhoto)} />
            <span className="upload-icon">↥</span><strong>{background ? "Replace wall photo" : "Upload wall photo"}</strong><small>{backgroundName || "JPG, PNG or WebP"}</small>
          </label>
          <label className="straight-toggle"><input aria-label="Photo is already straightened" type="checkbox" checked={sourceAlreadyStraight} onChange={(event) => { setSourceAlreadyStraight(event.target.checked); setNotice(event.target.checked ? "Straight photo mode selected" : "Perspective correction selected"); }} /><span><b>Photo is already straightened</b><small>Measure scale only; do not warp the image</small></span></label>
          <p className="field-heading">Known rectangle size</p>
          <div className="measure-grid reference-size">
            <label>Width <span><input aria-label="Reference rectangle width in centimeters" type="number" min="1" value={referenceWidth} onChange={(event) => setReferenceWidth(Number(event.target.value))} /> cm</span></label>
            <label>Height <span><input aria-label="Reference rectangle height in centimeters" type="number" min="1" value={referenceHeight} onChange={(event) => setReferenceHeight(Number(event.target.value))} /> cm</span></label>
          </div>
          {sourceBackground && <button className="calibrate-button" onClick={() => { setBackground(sourceBackground); setCalibrating(true); setNotice("Drag the four pins to mark the known rectangle"); }}>{calibrating ? "Calibrating reference…" : "⌗ Recalibrate reference"}</button>}
          {background && sourceBackground && !calibrating && (backgroundCropping ? <div className="crop-actions"><button onClick={() => setBackgroundCropping(false)}>Cancel</button><button onClick={applyBackgroundCrop}>Apply crop</button></div> : <button className="calibrate-button" onClick={startBackgroundCrop}>⌗ Crop background photo</button>)}
          <div className="hint"><b>Tip</b><span>The reference can be anywhere in the photo, as long as it is flat against the same wall plane as the posters.</span></div>
          <div className="shared-art-panel">
            <div className="shared-art-head"><p className="eyebrow">2 · Shared artwork</p>{artwork && <button className={artworkLockedToPosters ? "active" : ""} aria-label={artworkLockedToPosters ? "Unlock artwork from poster movement" : "Lock artwork to poster movement"} title={artworkLockedToPosters ? "Unlock artwork from poster movement" : "Move artwork together with dragged posters"} aria-pressed={artworkLockedToPosters} onClick={() => { setArtworkLockedToPosters((locked) => !locked); setNotice(artworkLockedToPosters ? "Artwork unlocked from posters" : "Artwork locked to poster movement"); }}><span aria-hidden="true">{artworkLockedToPosters ? "🔒" : "🔓"}</span></button>}</div>
            <label className={`art-dropzone ${artwork ? "has-art" : ""}`} onDragOver={(event) => event.preventDefault()} onDrop={dropArtwork} style={artwork ? { backgroundImage: `linear-gradient(#1b2a244f,#1b2a244f),url(${artwork})` } : undefined}>
              <input aria-label="Choose shared artwork for all posters" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => readImage(event, loadArtwork)} />
              <b>{artwork ? "Replace shared artwork" : "Drop shared artwork here"}</b><span>{artworkName || "or click to choose an image"}</span>
            </label>
            {artwork && <>
              <div className="mode-switch artwork-modes" aria-label="Editing mode"><button className={mode === "poster" ? "active" : ""} onClick={() => { setMode("poster"); setNotice("Artwork shown through posters"); }}>Posters</button><button className={mode === "image" && artworkEditMode === "transform" ? "active" : ""} onClick={() => { setMode("image"); setArtworkEditMode("transform"); setNotice("Transform shared artwork"); }}>Transform</button><button className={mode === "image" && artworkEditMode === "crop" ? "active" : ""} onClick={() => { setMode("image"); setArtworkEditMode("crop"); setNotice("Crop shared artwork"); }}>Crop</button></div>
            </>}
          </div>
          <div className="poster-list-head"><p className="eyebrow">3 · Posters</p><div className="poster-list-actions"><button className={postersLocked ? "active" : ""} aria-label={postersLocked ? "Unlock poster positions" : "Lock poster positions"} title={postersLocked ? "Unlock poster positions" : "Lock poster positions"} aria-pressed={postersLocked} disabled={!posters.length} onClick={() => { setPostersLocked((locked) => !locked); setNotice(postersLocked ? "Poster positions unlocked" : "Poster positions locked"); }}><span aria-hidden="true">{postersLocked ? "🔒" : "🔓"}</span></button><button aria-label="Add poster" title="Add poster" onClick={addPoster}>＋</button></div></div>
          <div className="poster-list">
            {posters.map((poster) => <button key={poster.id} className={poster.id === selectedId ? "poster-row active" : "poster-row"} onClick={() => { setSelectedId(poster.id); setMode("poster"); }}><span className={`swatch ${poster.color}`} /> <b>{poster.name}</b><small>{poster.width} × {poster.height} cm</small></button>)}
            {!posters.length && <p className="empty-note">Add a poster to begin.</p>}
          </div>
          {posters.length > 1 && <div className="arrange-panel">
            <p className="eyebrow">Arrange all</p>
            <div className="arrange-grid">
              <button title="Align left edges" aria-label="Align poster left edges" onClick={() => arrange("left")}>┃←</button>
              <button title="Align horizontal centers" aria-label="Align poster horizontal centers" onClick={() => arrange("hcenter")}>│↔</button>
              <button title="Align right edges" aria-label="Align poster right edges" onClick={() => arrange("right")}>→┃</button>
              <button title="Align top edges" aria-label="Align poster top edges" onClick={() => arrange("top")}>━↑</button>
              <button title="Align vertical centers" aria-label="Align poster vertical centers" onClick={() => arrange("vcenter")}>─↕</button>
              <button title="Align bottom edges" aria-label="Align poster bottom edges" onClick={() => arrange("bottom")}>↓━</button>
            </div>
            <div className="distribute-grid"><button onClick={() => arrange("hspace")}>↔ Even columns</button><button onClick={() => arrange("vspace")}>↕ Even rows</button></div>
          </div>}
        </aside>

        <section className="canvas-wrap">
          <div className="canvas-toolbar"><span><b>{calibrating ? "Mark a known rectangle" : "Calibrated room photo"}</b></span><span className="zoom"><button aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(45, value - 10))}>−</button>{zoom}%<button aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(1000, value + 10))}>＋</button></span></div>
          {activeCorner && <div className={`corner-loupe pinned ${corners[activeCorner].x > 50 ? "loupe-left" : "loupe-right"}`}><canvas ref={loupeRef} width="180" height="180" /><div className="loupe-crosshair" /><span>{activeCorner.toUpperCase()} · 8× detail</span></div>}
          <div ref={canvasWrapRef} className="canvas-scroller"><div className="canvas-stage" style={{ width: `min(${zoom / 100 * 800}px, ${zoom}%)` }}>
            <div ref={canvasRef} className={`wall-canvas ${background ? "photo-wall" : "sample-wall"} ${calibrating ? "calibrating" : ""}`} style={{ aspectRatio: calibrating ? `${sourceAspect}` : backgroundCropping ? `${uncroppedWallWidth} / ${uncroppedWallHeight}` : `${wallWidth} / ${wallHeight}`, backgroundImage: background ? `url(${calibrating ? sourceBackground : backgroundCropping ? uncroppedBackground : background})` : undefined }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { if (!calibrating) dropArtwork(event); }} onPointerDown={clearCanvasSelection} onPointerMove={continueDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onPointerLeave={(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) endDrag(); }}>
              {!background && <><div className="sun-patch" /><div className="floor"><div className="plant">♧</div></div></>}
              {calibrating ? <div className="calibration-layer">
                <div className="calibration-shade" />
                <div className="wall-edge primary" style={edgeStyle(calibrationCorners.tl, calibrationCorners.tr)}><span>WIDTH · {referenceWidth} cm</span></div>
                <div className="wall-edge primary" style={edgeStyle(calibrationCorners.tl, calibrationCorners.bl)}><span>HEIGHT · {referenceHeight} cm</span></div>
                <div className="wall-edge" style={edgeStyle(calibrationCorners.tr, calibrationCorners.br)} />
                <div className="wall-edge" style={edgeStyle(calibrationCorners.bl, calibrationCorners.br)} />
                {(sourceAlreadyStraight ? ["tl", "br"] as CornerName[] : Object.keys(corners) as CornerName[]).map((corner) => <button key={corner} aria-label={`Move ${corner} reference corner`} className="corner-pin" style={{ left: `${calibrationCorners[corner].x}%`, top: `${calibrationCorners[corner].y}%` }} onPointerDown={(event) => beginCornerDrag(event, corner)}><span>{corner.toUpperCase()}</span></button>)}
                <div className="calibration-card"><b>Mark your reference rectangle</b><span>{sourceAlreadyStraight ? "Drag the two pins around the known rectangle. Its measured size sets the scale without changing the photo." : "Drag the four pins to its corners. The whole photo will be straightened; nothing outside the rectangle is cropped."}</span><button onClick={straightenWall}>{sourceAlreadyStraight ? "Set photo scale" : "Straighten photo"}</button></div>
              </div> : <>
              {!backgroundCropping && artwork && mode === "image" && <div className="artwork-layer" style={{ left: `${artworkX}%`, top: `${artworkY}%`, width: `${artworkScale}%`, transform: `rotate(${artworkRotation}deg)` }} onPointerDown={beginArtworkDrag}>
                <img className={artworkEditMode === "crop" ? "artwork-image crop-source" : "artwork-image"} draggable={false} src={artwork} alt="Shared artwork editing layer" style={{ filter: artworkFilter, clipPath: artworkEditMode === "transform" ? `inset(${artworkCrop.top}% ${100 - artworkCrop.right}% ${100 - artworkCrop.bottom}% ${artworkCrop.left}%)` : undefined }} />
                {artworkEditMode === "crop" && <><img className="artwork-image crop-preview" draggable={false} src={artwork} alt="" style={{ filter: artworkFilter, clipPath: `inset(${artworkCrop.top}% ${100 - artworkCrop.right}% ${100 - artworkCrop.bottom}% ${artworkCrop.left}%)` }} /><div className="artwork-crop-box" style={{ left: `${artworkCrop.left}%`, top: `${artworkCrop.top}%`, width: `${artworkCrop.right - artworkCrop.left}%`, height: `${artworkCrop.bottom - artworkCrop.top}%` }}>{(["left", "right", "top", "bottom"] as ArtworkEdge[]).map((edge) => <button key={edge} type="button" data-edge={edge} aria-label={`Crop artwork from ${edge} edge`} className={`artwork-resize artwork-resize-${edge}`} onPointerDown={beginArtworkCrop} />)}</div></>}
                {artworkEditMode === "transform" && (["left", "right", "top", "bottom"] as ArtworkEdge[]).map((edge) => <button key={edge} type="button" data-edge={edge} aria-label={`Scale artwork from ${edge} edge`} className={`artwork-resize artwork-resize-${edge}`} onPointerDown={beginArtworkResize} />)}
              </div>}
              {backgroundCropping && <div className="background-crop-layer"><div className="background-crop-box" style={{ left: `${cropRect.left}%`, top: `${cropRect.top}%`, width: `${cropRect.right - cropRect.left}%`, height: `${cropRect.bottom - cropRect.top}%` }}>{(["left", "right", "top", "bottom"] as CropEdge[]).map((edge) => <button key={edge} aria-label={`Move ${edge} crop edge`} className={`crop-edge crop-${edge}`} onPointerDown={(event) => beginCropDrag(event, edge)}><span /></button>)}</div></div>}
              {!backgroundCropping && posters.map((poster) => {
                const selectedPoster = poster.id === selectedId;
                return <div
                  key={poster.id}
                  role="button"
                  aria-label={`${poster.name}, ${poster.width} by ${poster.height} centimeters`}
                  tabIndex={0}
                  className={`poster-frame ${selectedPoster ? "selected" : ""} ${mode === "image" && selectedPoster ? "editing" : ""} ${postersLocked ? "locked" : ""}`}
                  style={{ left: `${poster.x / wallWidth * 100}%`, top: `${poster.y / wallHeight * 100}%`, width: `${poster.width / wallWidth * 100}%`, height: `${poster.height / wallHeight * 100}%`, "--poster-border-color": poster.borderColor, "--poster-border-width": `${poster.borderWidth / wallWidth * 100}cqw` } as React.CSSProperties}
                  onPointerDown={(event) => beginDrag(event, poster)}
                >
                  {artwork ? <img className="shared-cutout" draggable={false} src={artwork} alt="" style={{ left: `${(artworkX / 100 * wallWidth - poster.x) / poster.width * 100}%`, top: `${(artworkY / 100 * wallHeight - poster.y) / poster.height * 100}%`, width: `${artworkScale / 100 * wallWidth / poster.width * 100}%`, transform: `translate(-50%,-50%) rotate(${artworkRotation}deg)`, clipPath: `inset(${artworkCrop.top}% ${100 - artworkCrop.right}% ${100 - artworkCrop.bottom}% ${artworkCrop.left}%)`, filter: artworkFilter }} /> : <div className={`placeholder-art ${poster.color}`}>{poster.color === "sun" ? <span>FORM<br/>FOLLOWS<br/><i>FEELING</i></span> : <span>0{poster.id}</span>}</div>}
                  {mode === "image" && selectedPoster && <div className="crop-grid" />}
                  <div className="poster-border" />
                  {selectedPoster && <span className="size-badge">{poster.width} × {poster.height}</span>}
                </div>;
              })}
              {!backgroundCropping && !posters.length && <button className="empty-canvas" onClick={addPoster}>＋ Add your first poster</button>}
              </>}
            </div>
          </div></div>
          <div className="canvas-footer"><p className="canvas-help">{calibrating ? "The reference determines perspective and centimeters; the full photo stays visible" : backgroundCropping ? "Drag the left, right, top, or bottom edge · the dimmed area will be removed" : artwork && mode === "image" ? artworkEditMode === "crop" ? "Drag an orange edge to crop · drag inside or use arrow keys to reposition" : "Drag inside or use arrow keys to move · drag an orange edge to scale" : "Drag a poster to position it · arrow keys nudge by 1 cm · Shift + arrows by 5 cm"}</p>{!calibrating && <button className="add-poster" onClick={addPoster}>＋ Add poster</button>}</div>
        </section>

        <aside className="right-panel panel">
          {selected ? <>
            <div className="inspector-title"><div><p className="eyebrow">Selected</p><h2>{selected.name}</h2></div><button className="icon-button" aria-label="Close poster inspector" title="Unselect poster" onClick={() => setSelectedId(0)}>×</button></div>
            <div className="measure-grid inspector-grid">
              <DimensionInput key={`${selected.id}-width-${selected.width}`} label="Width" value={selected.width} onCommit={(value) => fitPoster(selected, { width: value })} />
              <DimensionInput key={`${selected.id}-height-${selected.height}`} label="Height" value={selected.height} onCommit={(value) => fitPoster(selected, { height: value })} />
            </div>
            <button className="apply-all" onClick={() => applySizeToAll(selected)}>Apply size to all posters</button>
            <div className="frame-controls"><label>Border color <input aria-label="Poster border color" type="color" value={selected.borderColor} onChange={(event) => fitPoster(selected, { borderColor: event.target.value })} /></label><DimensionInput key={`${selected.id}-border-${selected.borderWidth}`} label="Border width" min={0} value={selected.borderWidth} onCommit={(value) => fitPoster(selected, { borderWidth: value })} /></div>
            <button className="apply-all" onClick={() => applyBorderToAll(selected)}>Apply border to all posters</button>
            <p className="tip">This frame reveals its part of the shared artwork. Use the left panel to move or apply the artwork layer.</p>
            <button className="delete-poster" aria-label={`Delete ${selected.name}`} onClick={removeSelected}><span aria-hidden="true">🗑</span> Delete poster</button>
          </> : <div className="empty-inspector"><span>□</span><h2>No poster selected</h2><p>Add a poster to edit its size and artwork.</p><button className="apply" onClick={addPoster}>Add poster</button></div>}
          {artwork && <div className="art-adjustments">
            <p className="eyebrow">Shared artwork</p><h2>Image adjustments</h2>
            <AdjustmentSlider label="Rotation" value={artworkRotation} min={-180} max={180} reset={0} unit="°" onChange={setArtworkRotation} />
            <AdjustmentSlider label="Brightness" value={artworkBrightness} min={0} max={200} reset={100} unit="%" onChange={setArtworkBrightness} />
            <AdjustmentSlider label="Contrast" value={artworkContrast} min={0} max={200} reset={100} unit="%" onChange={setArtworkContrast} />
            <AdjustmentSlider label="Saturation" value={artworkSaturation} min={0} max={200} reset={100} unit="%" onChange={setArtworkSaturation} />
            <AdjustmentSlider label="Hue" value={artworkHue} min={-180} max={180} reset={0} unit="°" onChange={setArtworkHue} />
            <button className="reset-crop" onClick={() => setArtworkCrop({ left: 0, top: 0, right: 100, bottom: 100 })}>Reset artwork crop</button>
          </div>}
        </aside>
      </section>
    </main>
  );
}
