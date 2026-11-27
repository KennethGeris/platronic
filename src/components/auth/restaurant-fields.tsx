"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { slugify } from "@/lib/slug";

export function RestaurantFields({
  defaultName = "",
  defaultSlug = "",
}: {
  defaultName?: string;
  defaultSlug?: string;
}) {
  const t = useTranslations("auth");
  const common = useTranslations("common");
  const [name, setName] = useState(defaultName);
  const [slug, setSlug] = useState(defaultSlug);
  const [slugTouched, setSlugTouched] = useState(Boolean(defaultSlug));

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="restaurantName">{t("restaurantName")}</Label>
        <Input
          id="restaurantName"
          name="restaurantName"
          value={name}
          onChange={(event) => {
            const value = event.target.value;
            setName(value);
            if (!slugTouched) {
              setSlug(slugify(value));
            }
          }}
          autoComplete="organization"
          required
          minLength={2}
          maxLength={80}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="slug">
          {t("restaurantSlug")}{" "}
          <span className="font-normal text-muted-foreground">
            ({common("optional")})
          </span>
        </Label>
        <div className="flex h-11 items-center rounded-md border border-input bg-card shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
          <span className="pl-3 text-sm text-muted-foreground">/r/</span>
          <input
            id="slug"
            name="slug"
            value={slug}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(
                event.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9-]/g, "-")
                  .replace(/-+/g, "-")
                  .slice(0, 48),
              );
            }}
            pattern="[a-z0-9-]*"
            maxLength={48}
            className="h-full flex-1 bg-transparent px-2 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            placeholder="my-restaurant"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {t("restaurantSlugHint")}
        </p>
      </div>
    </>
  );
}
