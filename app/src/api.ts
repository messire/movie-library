import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export interface Folder {
  id: number;
  path: string;
  movieCount: number;
}

export interface MovieDetails {
  title: string;
  year: number | null;
  rating: number | null;
  genres: string[];
  comment: string;
}

/** A movie's picture: a frame from the film or the user's own image. */
export interface PosterRef {
  kind: "frame" | "custom";
  /** Changes with every new picture. */
  version: number;
}

export interface Movie extends MovieDetails {
  id: number;
  poster: PosterRef | null;
  /** Where the UI loads the picture from; set by the library controller (not by the backend). */
  posterUrl?: string | null;
  /** UI only: this list entry is a folder or a series, not a single file (see features/library/entries.ts). */
  entry?: import("./features/library/entries").EntryInfo;
  folderId: number | null;
  path: string;
  fileName: string;
  extension: string;
  size: number;
  sizeText: string;
  missing: boolean;
  addedAt: number;
}

export interface SyncReport {
  added: number;
  updated: number;
  missing: number;
}

export interface RescanResult {
  report: SyncReport;
  errors: { path: string; message: string }[];
}

export const libraryFolders = () => invoke<Folder[]>("library_folders");

export const addLibraryFolder = (path: string) =>
  invoke<{ folder: Folder; report: SyncReport }>("add_library_folder", { path });

export const removeLibraryFolder = (id: number) => invoke<void>("remove_library_folder", { id });

export const rescanLibrary = () => invoke<RescanResult>("rescan_library");

export const listMovies = (search?: string) => invoke<Movie[]>("list_movies", { search: search || null });

export const updateMovie = (id: number, details: MovieDetails) =>
  invoke<Movie>("update_movie", { id, details });

export const openMovie = (id: number) => invoke<void>("open_movie", { id });

export const revealMovie = (id: number) => invoke<void>("reveal_movie", { id });

/** Series-level details the user edited (#27), by series key. */
export interface SeriesDetails extends MovieDetails {
  key: string;
}

export const listSeries = () => invoke<SeriesDetails[]>("list_series");

export const updateSeries = (key: string, details: MovieDetails) => invoke<SeriesDetails>("update_series", { key, details });

/** URL of a movie's picture (the app's `poster:` protocol); versioned, so it is never stale. */
export const posterUrl = (m: Pick<Movie, "id" | "poster">) =>
  m.poster ? `${convertFileSrc(String(m.id), "poster")}?v=${m.poster.version}` : null;

export interface PictureSettings {
  autoFrames: boolean;
  /** Empty: find ffmpeg on PATH. */
  ffmpegPath: string;
}

export interface PictureStatus extends PictureSettings {
  /** The ffmpeg in use, or null when none was found. */
  ffmpeg: string | null;
  /** Movies still waiting for a frame. */
  pending: number;
}

export const pictureStatus = () => invoke<PictureStatus>("picture_status");

export const setPictureSettings = (settings: PictureSettings) => invoke<PictureStatus>("set_picture_settings", { settings });

export const newMovieFrame = (id: number) => invoke<Movie>("new_movie_frame", { id });

export const setMoviePicture = (id: number, path: string) => invoke<Movie>("set_movie_picture", { id, path });

export const resetMoviePicture = (id: number) => invoke<Movie>("reset_movie_picture", { id });

export type DownloadStatus = "queued" | "running" | "paused" | "completed" | "failed";

export interface Download {
  id: number;
  kind: "http" | "torrent";
  source: string;
  dir: string;
  name: string | null;
  path: string | null;
  status: DownloadStatus;
  total: number | null;
  downloaded: number;
  error: string | null;
  addedAt: number;
  finishedAt: number | null;
  speed: number;
  connections: number;
}

export interface DownloadSettings {
  downloadDir: string;
  maxActive: number;
  speedLimit: number;
  connections: number;
  addToLibrary: boolean;
}

export const listDownloads = () => invoke<Download[]>("list_downloads");

export const addDownload = (source: string, dir?: string) =>
  invoke<Download>("add_download", { source, dir: dir || null });

export const pauseDownload = (id: number) => invoke<void>("pause_download", { id });

export const resumeDownload = (id: number) => invoke<void>("resume_download", { id });

export const removeDownload = (id: number, deleteFiles: boolean) =>
  invoke<void>("remove_download", { id, deleteFiles });

export const downloadSettings = () => invoke<DownloadSettings>("download_settings");

export const setDownloadSettings = (settings: DownloadSettings) =>
  invoke<DownloadSettings>("set_download_settings", { settings });

export const openDownload = (id: number) => invoke<void>("open_download", { id });

export const revealDownload = (id: number) => invoke<void>("reveal_download", { id });

/** Release channel: regular releases, or also pre-releases (docs/updates.md). */
export type UpdateChannel = "stable" | "preview";

export interface UpdateSettings {
  channel: UpdateChannel;
  /** Check for updates when the app starts. */
  autoCheck: boolean;
}

export interface UpdateStatus extends UpdateSettings {
  currentVersion: string;
  /** False in builds without the update signing key (local builds): updates are off. */
  enabled: boolean;
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  /** "rollback": back from a preview build to the stable release, an older version number. */
  kind: "upgrade" | "rollback";
  channel: UpdateChannel;
  notes: string | null;
  /** Release date, Unix seconds. */
  date: number | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

export const updateStatus = () => invoke<UpdateStatus>("update_status");

export const setUpdateSettings = (settings: UpdateSettings) => invoke<UpdateStatus>("set_update_settings", { settings });

/** Reads the selected channel's manifest; null when there is nothing to install. */
export const checkForUpdate = () => invoke<UpdateInfo | null>("check_for_update");

/** Installs the update found by the last check; the app closes and the new version starts. */
export const installUpdate = () => invoke<void>("install_update");
