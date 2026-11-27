import type { MetadataRoute } from "next";

/** Keep restaurant-only screens out of public search results. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/login",
        "/signup",
        "/onboarding",
        "/dashboard",
        "/invite/",
        "/menu",
        "/orders",
        "/kitchen",
        "/tables",
        "/reservations",
        "/customers",
        "/inventory",
        "/reports",
        "/staff",
        "/settings",
        "/profile",
        "/api/",
      ],
    },
  };
}
