import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  ExternalLink,
  Link2,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  CopyButton,
  EmptyState,
  IconButton,
  Input,
  Menu,
  Modal,
  Select,
  Skeleton,
  TableFrame,
  Tooltip,
  tableStyles,
  useToast,
} from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { isDemoEmail } from "../../lib/demo";
import { useAuth } from "../auth/AuthContext";
import {
  formatAbsoluteDate,
  formatNumber,
  formatRelativeDate,
  splitUrlDisplay,
} from "../../lib/formatters";
import { useDebouncedValue, useDocumentTitle, useMediaQuery } from "../../lib/hooks";
import type {
  LinkItem,
  LinkListResponse,
  LinkSortOption,
  LinkStatusFilter,
} from "../../lib/types";
import { LinkFormDrawer } from "./LinkFormDrawer";
import styles from "./DashboardPage.module.css";

const PAGE_SIZE = 15;

function parseStatus(raw: string | null): LinkStatusFilter {
  if (raw === "active" || raw === "expired" || raw === "disabled") return raw;
  return "all";
}

function parseSort(raw: string | null): LinkSortOption {
  if (raw === "created_asc" || raw === "clicks_desc" || raw === "clicks_asc") return raw;
  return "created_desc";
}

function linkStatusBadge(link: LinkItem) {
  if (link.is_expired) {
    return (
      <Badge tone="expired" dot>
        Expired
      </Badge>
    );
  }
  if (!link.is_active) {
    return (
      <Badge tone="disabled" dot>
        Disabled
      </Badge>
    );
  }
  return (
    <Badge tone="active" dot>
      Active
    </Badge>
  );
}

export function DashboardPage() {
  useDocumentTitle("Dashboard | Snip");
  const { user } = useAuth();
  const isDemo = isDemoEmail(user?.email);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlSearch = searchParams.get("q") ?? "";
  const statusFilter = parseStatus(searchParams.get("status"));
  const sortOption = parseSort(searchParams.get("sort"));
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const isDesktop = useMediaQuery("(min-width: 1024px)", true);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"create" | "edit">("create");
  const [editingLink, setEditingLink] = useState<LinkItem | null>(null);
  const [confirmDeleteLink, setConfirmDeleteLink] = useState<LinkItem | null>(null);

  const pendingDeletesRef = useRef<Map<string, number>>(new Map());

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (!v || (k === "status" && v === "all") || (k === "sort" && v === "created_desc") || (k === "page" && v === "1")) {
              next.delete(k);
            } else {
              next.set(k, v);
            }
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Sync debounced search text into URL query params.
  useEffect(() => {
    if (debouncedSearch !== urlSearch) {
      updateParams({ q: debouncedSearch.trim() || null, page: "1" });
    }
  }, [debouncedSearch, urlSearch, updateParams]);

  // Press '/' to focus search immediately (zero animation).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Commit any pending delayed deletes on unmount so they are not silently dropped.
  useEffect(() => {
    const map = pendingDeletesRef.current;
    return () => {
      for (const [code, timerId] of map.entries()) {
        window.clearTimeout(timerId);
        void api.links.delete(code).catch(() => {});
      }
      map.clear();
    };
  }, []);

  const listQueryKey = ["links", { page, search: urlSearch, statusFilter, sortOption }] as const;

  const summaryQuery = useQuery({
    queryKey: ["analytics-summary"],
    queryFn: () => api.analytics.summary(),
  });

  const linksQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: () =>
      api.links.list({
        page,
        page_size: PAGE_SIZE,
        search: urlSearch || undefined,
        status: statusFilter,
        sort: sortOption,
      }),
  });

  // Optimistic toggle active/disabled with rollback on failure.
  const toggleActiveMutation = useMutation({
    mutationFn: ({ code, nextActive }: { code: string; nextActive: boolean }) =>
      api.links.update(code, { is_active: nextActive }),
    onMutate: async ({ code, nextActive }) => {
      await queryClient.cancelQueries({ queryKey: listQueryKey });
      const previous = queryClient.getQueryData<LinkListResponse>(listQueryKey);
      if (previous) {
        queryClient.setQueryData<LinkListResponse>(listQueryKey, {
          ...previous,
          items: previous.items.map((item) =>
            item.code === code ? { ...item, is_active: nextActive } : item,
          ),
        });
      }
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(listQueryKey, context.previous);
      }
      notify({
        tone: "error",
        message: err instanceof ApiError ? err.message : "Could not update link status.",
      });
    },
    onSuccess: (_data, { code, nextActive }) => {
      notify({
        message: nextActive ? `Re-enabled /${code}.` : `Disabled /${code}.`,
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["links"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics-summary"] });
    },
  });

  const handleConfirmDelete = (target: LinkItem) => {
    setConfirmDeleteLink(null);
    const snapshot = queryClient.getQueryData<LinkListResponse>(listQueryKey);
    if (snapshot) {
      queryClient.setQueryData<LinkListResponse>(listQueryKey, {
        ...snapshot,
        total: Math.max(0, snapshot.total - 1),
        items: snapshot.items.filter((item) => item.code !== target.code),
      });
    }

    const timerId = window.setTimeout(async () => {
      pendingDeletesRef.current.delete(target.code);
      try {
        await api.links.delete(target.code);
        void queryClient.invalidateQueries({ queryKey: ["links"] });
        void queryClient.invalidateQueries({ queryKey: ["analytics-summary"] });
      } catch (err) {
        if (snapshot) {
          queryClient.setQueryData(listQueryKey, snapshot);
        }
        notify({
          tone: "error",
          message: err instanceof ApiError ? err.message : `Could not delete /${target.code}.`,
        });
      }
    }, 5000);

    pendingDeletesRef.current.set(target.code, timerId);

    notify({
      message: `Deleted /${target.code}.`,
      durationMs: 5000,
      actionLabel: "Undo",
      onAction: () => {
        const pending = pendingDeletesRef.current.get(target.code);
        if (pending !== undefined) {
          window.clearTimeout(pending);
          pendingDeletesRef.current.delete(target.code);
          if (snapshot) {
            queryClient.setQueryData(listQueryKey, snapshot);
          }
          notify({ message: `Restored /${target.code}.` });
        }
      },
    });
  };

  const openCreateDrawer = () => {
    setEditingLink(null);
    setDrawerMode("create");
    setDrawerOpen(true);
  };

  const openEditDrawer = (link: LinkItem) => {
    setEditingLink(link);
    setDrawerMode("edit");
    setDrawerOpen(true);
  };

  const summary = summaryQuery.data;
  const listData = linksQuery.data;
  const hasFilters = Boolean(urlSearch) || statusFilter !== "all";

  const renderRowMenu = (link: LinkItem) => (
    <Menu
      items={[
        {
          label: "View analytics",
          icon: <BarChart3 size={15} strokeWidth={1.5} aria-hidden="true" />,
          onSelect: () => navigate(`/links/${link.code}`),
        },
        {
          label: "Open short link",
          icon: <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />,
          onSelect: () => window.open(link.short_url, "_blank", "noopener,noreferrer"),
        },
        {
          label: "Edit link",
          icon: <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />,
          dividerBefore: true,
          onSelect: () => openEditDrawer(link),
        },
        {
          label: link.is_active ? "Disable link" : "Enable link",
          icon: link.is_active ? (
            <PauseCircle size={15} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <PlayCircle size={15} strokeWidth={1.5} aria-hidden="true" />
          ),
          onSelect: () =>
            toggleActiveMutation.mutate({ code: link.code, nextActive: !link.is_active }),
        },
        {
          label: "Delete link",
          icon: <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />,
          danger: true,
          dividerBefore: true,
          onSelect: () => setConfirmDeleteLink(link),
        },
      ]}
      trigger={({ toggle, ...aria }) => (
        <IconButton label={`Actions for /${link.code}`} onClick={toggle} {...aria}>
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
        </IconButton>
      )}
    />
  );

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>Links</h1>
          <p className={styles.subtitle}>Manage destinations, custom aliases, and click totals.</p>
        </div>
        <Button variant="primary" size="md" onClick={openCreateDrawer}>
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>New link</span>
        </Button>
      </div>

      {isDemo && (
        <aside className={styles.demoBanner} aria-label="Demo workspace notice">
          <span>
            <strong>Demo workspace:</strong> seeded sample telemetry that resets daily. Create your
            own account for private links.
          </span>
        </aside>
      )}

      {/* Summary strip */}
      <section className={styles.summaryStrip} aria-label="Account summary">
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Total links</span>
          {summaryQuery.isLoading ? (
            <Skeleton width={72} height={32} />
          ) : summary ? (
            <div className={styles.metricValueRow}>
              <span className={styles.metricValue}>{formatNumber(summary.total_links)}</span>
              <span className={styles.metricMeta}>{formatNumber(summary.active_links)} active</span>
            </div>
          ) : (
            <span className={styles.metricMeta}>Unavailable</span>
          )}
        </div>

        <div className={styles.metric}>
          <span className={styles.metricLabel}>Total clicks</span>
          {summaryQuery.isLoading ? (
            <Skeleton width={88} height={32} />
          ) : summary ? (
            <div className={styles.metricValueRow}>
              <span className={styles.metricValue}>{formatNumber(summary.total_clicks)}</span>
              <span className={styles.metricMeta}>all time</span>
            </div>
          ) : (
            <span className={styles.metricMeta}>Unavailable</span>
          )}
        </div>

        <div className={styles.metric}>
          <span className={styles.metricLabel}>Clicks (last 7 days)</span>
          {summaryQuery.isLoading ? (
            <Skeleton width={110} height={32} />
          ) : summary ? (
            <div className={styles.metricValueRow}>
              <span className={styles.metricValue}>{formatNumber(summary.clicks_last_7_days)}</span>
              <span
                className={`${styles.metricMeta} ${
                  summary.change_pct !== null && summary.change_pct > 0
                    ? styles.deltaPos
                    : summary.change_pct !== null && summary.change_pct < 0
                      ? styles.deltaNeg
                      : ""
                }`}
              >
                {summary.change_pct === null
                  ? "new activity"
                  : `${summary.change_pct > 0 ? "+" : ""}${summary.change_pct}% vs prev 7d`}
              </span>
            </div>
          ) : (
            <span className={styles.metricMeta}>Unavailable</span>
          )}
        </div>
      </section>

      {/* Filter & search toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={16} strokeWidth={1.5} className={styles.searchIcon} aria-hidden="true" />
          <Input
            ref={searchInputRef}
            type="search"
            aria-label="Search links by title, code, or URL"
            placeholder="Search by title, code, or URL..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className={styles.searchInput}
          />
          {!searchInput && (
            <span className={styles.kbdHint} aria-hidden="true">
              /
            </span>
          )}
        </div>

        <div className={styles.filters}>
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => updateParams({ status: e.target.value, page: "1" })}
            className={styles.filterSelect}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="disabled">Disabled</option>
          </Select>

          <Select
            aria-label="Sort links"
            value={sortOption}
            onChange={(e) => updateParams({ sort: e.target.value, page: "1" })}
            className={styles.filterSelect}
          >
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
            <option value="clicks_desc">Most clicks</option>
            <option value="clicks_asc">Fewest clicks</option>
          </Select>
        </div>
      </div>

      {/* Main data view */}
      {linksQuery.isLoading ? (
        <TableFrame>
          <div style={{ padding: "16px", display: "grid", gap: "14px" }} aria-label="Loading links">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} height={36} />
            ))}
          </div>
        </TableFrame>
      ) : linksQuery.isError ? (
        <div className={styles.errorBox} role="alert">
          <strong>Could not load your links.</strong>
          <span>
            {linksQuery.error instanceof ApiError
              ? linksQuery.error.message
              : "Check your connection and retry."}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void linksQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : !listData || listData.items.length === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={<Search size={24} strokeWidth={1.5} aria-hidden="true" />}
            title="No links match these filters."
            description="Adjust your search term or status filter to see your other links."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchInput("");
                  updateParams({ q: null, status: null, sort: null, page: null });
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Link2 size={24} strokeWidth={1.5} aria-hidden="true" />}
            title="No links created yet."
            description="Create your first short link with an optional custom alias and expiry date."
            action={
              <Button variant="primary" onClick={openCreateDrawer}>
                Create your first link
              </Button>
            }
          />
        )
      ) : (
        <>
          {isDesktop ? (
            <TableFrame>
              <table className={tableStyles.table}>
                <thead>
                  <tr>
                    <th>Short link</th>
                    <th>Destination</th>
                    <th className={tableStyles.numeric}>Clicks</th>
                    <th>Created</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {listData.items.map((link) => {
                    const dest = splitUrlDisplay(link.target_url);
                    return (
                      <tr key={link.code}>
                        <td>
                          <div className={styles.linkPrimary}>
                            <Link to={`/links/${link.code}`} className={styles.codeLink}>
                              /{link.code}
                            </Link>
                            {link.title && <span className={styles.linkTitle}>{link.title}</span>}
                          </div>
                        </td>
                        <td className={styles.targetCell}>
                          <Tooltip content={link.target_url}>
                            <span className={styles.targetText}>
                              <span className={styles.targetHost}>{dest.host}</span>
                              <span>{dest.rest}</span>
                            </span>
                          </Tooltip>
                        </td>
                        <td className={tableStyles.numeric}>{formatNumber(link.click_count)}</td>
                        <td className={styles.dateCell}>
                          <Tooltip content={formatAbsoluteDate(link.created_at)}>
                            <time dateTime={link.created_at}>
                              {formatRelativeDate(link.created_at)}
                            </time>
                          </Tooltip>
                        </td>
                        <td className={styles.dateCell}>
                          {link.expires_at ? (
                            <Tooltip content={formatAbsoluteDate(link.expires_at)}>
                              <time dateTime={link.expires_at}>
                                {formatRelativeDate(link.expires_at)}
                              </time>
                            </Tooltip>
                          ) : (
                            "Never"
                          )}
                        </td>
                        <td>{linkStatusBadge(link)}</td>
                        <td>
                          <div className={styles.actionsCell}>
                            <CopyButton
                              value={link.short_url}
                              label="Copy"
                              variant="ghost"
                              size="sm"
                            />
                            {renderRowMenu(link)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableFrame>
          ) : (
            <div className={styles.mobileList}>
              {listData.items.map((link) => {
                const dest = splitUrlDisplay(link.target_url);
                return (
                  <article key={link.code} className={styles.mobileRow}>
                    <div className={styles.mobileTop}>
                      <div className={styles.linkPrimary}>
                        <Link to={`/links/${link.code}`} className={styles.codeLink}>
                          /{link.code}
                        </Link>
                        {link.title && <span className={styles.linkTitle}>{link.title}</span>}
                      </div>
                      {linkStatusBadge(link)}
                    </div>
                    <div className={styles.targetText} title={link.target_url}>
                      <span className={styles.targetHost}>{dest.host}</span>
                      <span>{dest.rest}</span>
                    </div>
                    <div className={styles.mobileMeta}>
                      <span className="mono tabular">{formatNumber(link.click_count)} clicks</span>
                      <span>Created {formatRelativeDate(link.created_at)}</span>
                      {link.expires_at && <span>Expires {formatRelativeDate(link.expires_at)}</span>}
                    </div>
                    <div className={styles.mobileActions}>
                      <CopyButton
                        value={link.short_url}
                        label="Copy link"
                        variant="secondary"
                        size="sm"
                      />
                      {renderRowMenu(link)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          <div className={styles.pagination}>
            <span className="tabular">
              Showing {(listData.page - 1) * listData.page_size + 1} to{" "}
              {Math.min(listData.page * listData.page_size, listData.total)} of{" "}
              {formatNumber(listData.total)} links
            </span>
            <div className={styles.paginationBtns}>
              <Button
                variant="secondary"
                size="sm"
                disabled={listData.page <= 1}
                onClick={() => updateParams({ page: String(listData.page - 1) })}
              >
                Previous
              </Button>
              <span className="mono tabular" style={{ fontSize: "13px", padding: "0 6px" }}>
                {listData.page} / {listData.total_pages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={listData.page >= listData.total_pages}
                onClick={() => updateParams({ page: String(listData.page + 1) })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      <LinkFormDrawer
        open={drawerOpen}
        mode={drawerMode}
        link={editingLink}
        onClose={() => setDrawerOpen(false)}
        onSaved={(saved) => {
          void queryClient.invalidateQueries({ queryKey: ["links"] });
          void queryClient.invalidateQueries({ queryKey: ["analytics-summary"] });
          notify({
            message:
              drawerMode === "create" ? `Created /${saved.code}.` : `Updated /${saved.code}.`,
          });
        }}
      />

      <Modal
        open={confirmDeleteLink !== null}
        onClose={() => setConfirmDeleteLink(null)}
        title={`Delete /${confirmDeleteLink?.code ?? ""}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDeleteLink(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (confirmDeleteLink) handleConfirmDelete(confirmDeleteLink);
              }}
            >
              Delete link
            </Button>
          </>
        }
      >
        <p style={{ fontSize: "14px", color: "var(--ink-secondary)" }}>
          Visitors hitting <code className="mono">/{confirmDeleteLink?.code}</code> will receive
          HTTP 404 and its click history will be removed. You will have 5 seconds to undo.
        </p>
      </Modal>
    </div>
  );
}
