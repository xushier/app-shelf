export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface User {
  id: number;
  username: string;
  role: string;
  permissions: Record<string, boolean>;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface SetupStatus {
  initialized: boolean;
  mount_root: string;
  data_dir: string;
  source_path: string | null;
  inbox_in_sync: boolean;
  library_in_sync: boolean;
  mount_writable: boolean;
  managed_dirs: Record<string, boolean>;
}

export interface Source {
  id: number;
  name: string;
  path: string;
  is_active: boolean;
  auto_rename: boolean;
  auto_organize: boolean;
  confidence_threshold: number;
  category_filters: string[];
  last_scan_at: string | null;
  created_at: string;
  inbox_in_sync: boolean;
  library_in_sync: boolean;
  exists: boolean;
}

export interface StorageStatus {
  mount_root: string;
  data_dir: string;
  mount_writable: boolean;
  total_bytes: number;
  free_bytes: number;
  inbox_in_sync: boolean;
  library_in_sync: boolean;
  managed_dirs: Record<string, string>;
  source_path: string | null;
}

export interface AppListItem {
  id: number;
  name: string;
  developer: string | null;
  category: string | null;
  description: string | null;
  icon_url: string | null;
  latest_version: string | null;
  artifact_count: number;
  categories: string[];
  platforms: string[];
  total_size: number;
  low_confidence: boolean;
  tags: string[];
  updated_at: string | null;
}

export interface FileInfo {
  id: number;
  path: string;
  size: number;
  ext: string;
  sha256: string | null;
  exists: boolean;
  parse_status: string;
}

export interface Artifact {
  id: number;
  app_id: number;
  version_id: number | null;
  file_id: number | null;
  entry_type: string;
  category: string;
  category_label: string;
  platform: string | null;
  arch: string | null;
  item_name: string | null;
  credit: string | null;
  origin: string | null;
  variant: string | null;
  version_label: string | null;
  note: string | null;
  source_url: string | null;
  confidence: number;
  recognized_by: string;
  status: string;
  naming_dirty: boolean;
  from_inbox: boolean;
  source_type: string;
  source_label: string;
  display_name: string | null;
  extra: Record<string, unknown>;
  file: FileInfo | null;
  download_url: string | null;
  target_path: string | null;
  updated_at: string | null;
}

export interface VersionInfo {
  id: number;
  label: string;
  channel: string;
  is_latest: boolean;
  release_date: string | null;
}

export interface AppDetail {
  id: number;
  name: string;
  developer: string | null;
  category: string | null;
  description: string | null;
  install_guide: string | null;
  screenshots: string[];
  icon_url: string | null;
  latest_version: string | null;
  tags: { id: number; name: string; color: string | null }[];
  versions: VersionInfo[];
  artifacts: Artifact[];
  created_at: string | null;
  updated_at: string | null;
}

export interface Job {
  id: number;
  type: string;
  status: string;
  priority: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
  progress: number;
  total: number;
  error: string | null;
  attempts: number;
  max_attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface DashboardStats {
  apps: number;
  artifacts: number;
  total_size: number;
  missing: number;
  low_confidence: number;
  pending_jobs: number;
}

export interface SettingsPayload {
  naming_templates: Record<string, string>;
  dir_templates: Record<string, string>;
  ai: Record<string, unknown>;
  scanner: Record<string, unknown>;
  share: Record<string, unknown>;
  system: Record<string, unknown>;
}

export interface TrashItem {
  id: number;
  artifact_id: number | null;
  app_name: string | null;
  name: string;
  path: string | null;
  size: number;
  deleted_at: string | null;
}

export interface LinkItem {
  id: number;
  name: string;
  url: string;
  app_id: number | null;
  mode: string;
  category: string;
  platform: string | null;
  json_path_version: string | null;
  json_path_url: string | null;
  headers: Record<string, string>;
  interval_minutes: number;
  enabled: boolean;
  last_checked_at: string | null;
  last_version: string | null;
  created_at: string;
}

export interface ShareInfo {
  id: number;
  token: string;
  artifact_id: number;
  url: string;
  has_password: boolean;
  expires_at: string | null;
  max_downloads: number | null;
  download_count: number;
  created_at: string | null;
}

export interface PublicShare {
  token: string;
  app_name: string;
  display_name: string | null;
  size: number;
  requires_password: boolean;
  expires_at: string | null;
  remaining_downloads: number | null;
  valid: boolean;
}

export interface AppShareInfo {
  token: string;
  url: string;
}

export interface AppFacetCategory {
  value: string;
  label: string;
  count: number;
}

export interface AppFacets {
  total: number;
  categories: AppFacetCategory[];
  developers?: string[];
}

export interface RenamePreview {
  artifact_id: number;
  filename: string;
  current_name: string | null;
  target_dir: string | null;
  target_path: string | null;
  changed: boolean;
  naming_dirty: boolean;
}

export interface MetaOptions {
  categories: { value: string; label: string }[];
  platforms: { value: string; label: string }[];
  archs: string[];
  placeholders: string[];
  default_filename_templates: Record<string, string>;
  default_dir_templates: Record<string, string>;
  job_statuses: string[];
  job_types: string[];
  permissions: Record<string, string>;
}
