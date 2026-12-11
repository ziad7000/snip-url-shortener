export interface User {
  id: number;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: User;
}

export interface LinkItem {
  id: number;
  code: string;
  short_url: string;
  target_url: string;
  title: string | null;
  user_id: number | null;
  created_at: string;
  expires_at: string | null;
  is_active: boolean;
  is_expired: boolean;
  click_count: number;
}

export interface LinkListResponse {
  items: LinkItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface LinkCreatePayload {
  target_url: string;
  custom_alias?: string | null;
  title?: string | null;
  expires_at?: string | null;
}

export interface LinkUpdatePayload {
  target_url?: string;
  title?: string | null;
  expires_at?: string | null;
  is_active?: boolean;
}

export interface AliasCheckResponse {
  alias: string;
  available: boolean;
  reason: string | null;
}

export type LinkStatusFilter = "all" | "active" | "expired" | "disabled";
export type LinkSortOption = "created_desc" | "created_asc" | "clicks_desc" | "clicks_asc";
export type AnalyticsInterval = "day" | "hour";

export interface TimeSeriesPoint {
  bucket: string;
  clicks: number;
}

export interface BreakdownItem {
  label: string;
  count: number;
  percentage: number;
}

export interface LinkAnalyticsResponse {
  code: string;
  from_at: string;
  to_at: string;
  interval: AnalyticsInterval;
  total_clicks: number;
  all_time_clicks: number;
  unique_visitors: number;
  series: TimeSeriesPoint[];
  referrers: BreakdownItem[];
  browsers: BreakdownItem[];
  operating_systems: BreakdownItem[];
  devices: BreakdownItem[];
  countries: BreakdownItem[];
}

export interface TopLinkItem {
  code: string;
  short_url: string;
  title: string | null;
  target_url: string;
  click_count: number;
}

export interface AnalyticsSummaryResponse {
  total_links: number;
  active_links: number;
  total_clicks: number;
  clicks_last_7_days: number;
  clicks_prev_7_days: number;
  change_pct: number | null;
  top_links: TopLinkItem[];
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}
