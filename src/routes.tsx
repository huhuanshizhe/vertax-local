import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, type RouteObject } from "react-router-dom";

import { CustomerErrorBoundary } from "@/pages/customer/error-boundary";
import { RadarErrorBoundary } from "@/pages/customer/radar/error-boundary";
import RadarLoading from "@/pages/customer/radar/loading";
import { CustomerLayout } from "@/layouts/CustomerLayout";
import { RadarLayout } from "@/layouts/RadarLayout";
import { RootLayout } from "@/layouts/RootLayout";
import CustomerHomePage from "@/pages/customer/home";
const KnowledgeAssetsPage = lazy(() => import("@/pages/customer/knowledge/assets"));
const KnowledgeCompanyPage = lazy(() => import("@/pages/customer/knowledge/company"));
const KnowledgeEvidencePage = lazy(() => import("@/pages/customer/knowledge/evidence"));
const SocialStrategiesPage = lazy(() => import("@/pages/customer/social/strategies"));
const SocialCampaignsPage = lazy(() => import("@/pages/customer/social/campaigns"));
const SocialCampaignDetailPage = lazy(() => import("@/pages/customer/social/campaign-detail"));
const SocialCalendarPage = lazy(() => import("@/pages/customer/social/calendar"));
const SocialIntegrationsPage = lazy(() => import("@/pages/customer/social/integrations"));
const RadarIndexPage = lazy(() => import("@/pages/customer/radar/index"));
const RadarCandidatesPage = lazy(() => import("@/pages/customer/radar/candidates"));
const RadarProspectsPage = lazy(() => import("@/pages/customer/radar/prospects"));
const RadarOpportunitiesPage = lazy(() => import("@/pages/customer/radar/opportunities"));
const RadarProfilesPage = lazy(() => import("@/pages/customer/radar/profiles"));
const RadarTargetingPage = lazy(() => import("@/pages/customer/radar/targeting"));
const RadarSearchPage = lazy(() => import("@/pages/customer/radar/search"));
const GrowthTopicsPage = lazy(() => import("@/pages/customer/growth/topics"));
const GrowthPlansPage = lazy(() => import("@/pages/customer/growth/plans"));
const GrowthContentsPage = lazy(() => import("@/pages/customer/growth/contents"));
const GrowthContentDetailPage = lazy(() => import("@/pages/customer/growth/content-detail"));
const LicensePage = lazy(() => import("@/pages/customer/license"));
const TaskSettingsPage = lazy(() => import("@/pages/customer/settings"));

function withRadarSuspense(element: ReactNode) {
  return (
    <Suspense fallback={<RadarLoading />}>
      {element}
    </Suspense>
  );
}

export const appRoutes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      { index: true, element: <Navigate to="/customer/home" replace /> },
      {
        path: "customer",
        element: <CustomerLayout />,
        errorElement: <CustomerErrorBoundary />,
        children: [
          { path: "home", element: <CustomerHomePage /> },
          { path: "license", element: <Suspense fallback={null}><LicensePage /></Suspense> },
          { path: "settings", element: <Navigate to="/admin/settings" replace /> },
          { path: "assets", element: <Navigate to="/customer/knowledge/assets" replace /> },
          { path: "knowledge", element: <Navigate to="/customer/knowledge/assets" replace /> },
          { path: "knowledge/assets", element: <Suspense fallback={null}><KnowledgeAssetsPage /></Suspense> },
          { path: "knowledge/company", element: <Suspense fallback={null}><KnowledgeCompanyPage /></Suspense> },
          { path: "knowledge/evidence", element: <Suspense fallback={null}><KnowledgeEvidencePage /></Suspense> },
          { path: "social/strategies", element: <Suspense fallback={null}><SocialStrategiesPage /></Suspense> },
          { path: "social/campaigns", element: <Suspense fallback={null}><SocialCampaignsPage /></Suspense> },
          { path: "social/campaigns/:id", element: <Suspense fallback={null}><SocialCampaignDetailPage /></Suspense> },
          { path: "social/calendar", element: <Suspense fallback={null}><SocialCalendarPage /></Suspense> },
          { path: "social/integrations", element: <Suspense fallback={null}><SocialIntegrationsPage /></Suspense> },
          { path: "growth", element: <Navigate to="/customer/growth/topics" replace /> },
          { path: "growth/topics", element: <Suspense fallback={null}><GrowthTopicsPage /></Suspense> },
          { path: "growth/plans", element: <Suspense fallback={null}><GrowthPlansPage /></Suspense> },
          { path: "growth/contents", element: <Suspense fallback={null}><GrowthContentsPage /></Suspense> },
          { path: "growth/contents/:id", element: <Suspense fallback={null}><GrowthContentDetailPage /></Suspense> },
          {
            path: "radar",
            element: <RadarLayout />,
            errorElement: <RadarErrorBoundary />,
            children: [
              { index: true, element: withRadarSuspense(<RadarIndexPage />) },
              { path: "candidates", element: withRadarSuspense(<RadarCandidatesPage />) },
              { path: "prospects", element: withRadarSuspense(<RadarProspectsPage />) },
              { path: "opportunities", element: withRadarSuspense(<RadarOpportunitiesPage />) },
              { path: "profiles", element: withRadarSuspense(<RadarProfilesPage />) },
              { path: "targeting", element: withRadarSuspense(<RadarTargetingPage />) },
              { path: "search", element: withRadarSuspense(<RadarSearchPage />) },
              { path: "tasks", element: <Navigate to="/customer/radar" replace /> },
            ],
          },
        ],
      },
      {
        path: "admin",
        element: <CustomerLayout />,
        errorElement: <CustomerErrorBoundary />,
        children: [
          { path: "settings", element: <Suspense fallback={null}><TaskSettingsPage /></Suspense> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/customer/home" replace /> },
];
