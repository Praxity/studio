import { createTranslator } from "use-intl/core";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
import type { AuthoredSetting, DesignInspection, SavedSetting } from "./export/inspect-design";

function shown(setting: AuthoredSetting) {
	return {
		path: setting.path,
		value: typeof setting.value === "string" ? setting.value : JSON.stringify(setting.value),
		file: setting.file,
	};
}

export function designInspectionText(report: DesignInspection, locale: "en" | "fr"): string {
	const t = createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "inspectDesign",
	});
	const saved = (settings: SavedSetting[], indent: string) =>
		settings.map(
			(setting) => `${indent}${t(setting.differs ? "differs" : "matches", shown(setting))}`,
		);
	const fonts = {
		pairing: t(`pairings.${report.typography.pairing as "sans" | "book" | "clear"}`),
		body: report.typography.body,
		headings: report.typography.headings,
	};
	const lines = [
		t("title", { title: report.course.title }),
		t("scope"),
		report.sources.length > 1
			? t("sourcesLesson", { file: report.sources[1] })
			: t("sourcesCourse"),
		"",
		t("palette", { palette: report.palette.generated }),
		...saved(report.palette.saved, "  "),
		t("colorMode", { mode: t(`colorModes.${report.colorMode}`) }),
		t("fonts", fonts),
		...saved(report.typography.saved, "  "),
		t("motion", report.motion),
		"",
		t("colours"),
	];
	for (const { role, mode, generated, saved: settings } of report.colors)
		lines.push(
			`  ${t(settings.length ? "generated" : "generatedOnly", {
				role: t(`roles.${role}`),
				mode: t(`modes.${mode}`),
				value: generated,
			})}`,
			...saved(settings, "    "),
		);
	lines.push("", t("accentUse"));
	for (const { mode, ...values } of report.sharedAccent)
		lines.push(`  ${t("accentValues", { mode: t(`modeTitles.${mode}`), ...values })}`);
	for (const setting of report.noEffect)
		lines.push(
			`  ${t(setting.path === "design.colorButtonText" ? "noEffectButtonText" : "noEffectAccent", shown(setting))}`,
		);
	if (report.customCss || report.pageStyles.length)
		lines.push(
			"",
			t("notCovered"),
			...(report.customCss ? [`  ${t("customCss", report.customCss)}`] : []),
			...report.pageStyles.map((file) => `  ${t("pageStyles", { file })}`),
		);
	if (report.notPublished.length)
		lines.push(
			"",
			t("lessonSettings"),
			`  ${t("lessonSettingsReason")}`,
			...report.notPublished.map((entry) => `  ${t("notPublished", entry)}`),
		);
	if (report.warnings.length)
		lines.push(
			"",
			t("warnings"),
			...report.warnings.map((warning) => {
				const message = "hint" in warning ? `${warning.message}. ${warning.hint}` : warning.message;
				return `  ${t("warning", { file: warning.file, message })}`;
			}),
		);
	return `${lines.join("\n")}\n`;
}
