import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export async function ModuleLocked() {
  const locked = await getTranslations("modules.locked");
  const nav = await getTranslations("nav");

  return (
    <div className="mx-auto max-w-3xl">
      <Card>
        <CardContent className="space-y-3 p-6">
          <h1 className="text-xl font-bold tracking-tight">
            {locked("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{locked("body")}</p>
          <Link
            href="/dashboard"
            className={buttonClasses({ variant: "outline", size: "sm" })}
          >
            {nav("dashboard")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
