import { invoke } from "@tauri-apps/api/core";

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

export interface Movie extends MovieDetails {
  id: number;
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
