import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export async function SetupPanel() {
  const t = await getTranslations("setup");

  return (
    <Card className="border-amber-300 bg-amber-50/60">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-amber-950/80">{t("body")}</p>
        <ol className="space-y-2 text-sm text-amber-950">
          <li className="flex gap-2">
            <span className="font-mono text-xs font-bold">1</span>
            {t("steps.one")}
          </li>
          <li className="flex gap-2">
            <span className="font-mono text-xs font-bold">2</span>
            {t("steps.two")}
          </li>
          <li className="flex gap-2">
            <span className="font-mono text-xs font-bold">3</span>
            {t("steps.three")}
          </li>
          <li className="flex gap-2">
            <span className="font-mono text-xs font-bold">4</span>
            {t("steps.four")}
          </li>
        </ol>
        <Alert variant="info" className="bg-white/70">
          {t("docs")}: <code className="font-mono text-xs">docs/setup.md</code>
        </Alert>
      </CardContent>
    </Card>
  );
}
