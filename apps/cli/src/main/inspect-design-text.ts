import { createTranslator } from "use-intl/core";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
import type { AuthoredSetting, DesignInspection } from "./export/inspect-design";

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
	const lines = [
		t("title", { title: report.course.title }),
		t("scope"),
		t("summary", { palette: report.palette, mode: t(`colorModes.${report.colorMode}`) }),
		...(report.paletteSetting && report.paletteSetting.status !== "used"
			? [
					`  ${t(report.paletteSetting.status === "renamed" ? "paletteRenamed" : "paletteInvalid", {
						...shown(report.paletteSetting),
						palette: report.palette,
					})}`,
				]
			: []),
		report.sources.length > 1
			? t("sourcesLesson", { file: report.sources[1] })
			: t("sourcesCourse"),
		"",
		t("colours"),
	];
	for (const { role, modes } of report.colors)
		for (const { mode, settings, from, start, published, contrastAdjusted } of modes) {
			const label = { role: t(`roles.${role}`), mode: t(`modes.${mode}`), start, published };
			const used = settings.find((setting) => setting.path === from);
			lines.push(
				`  ${
					used
						? t(contrastAdjusted ? "usedContrast" : "used", { ...label, ...shown(used) })
						: t(contrastAdjusted ? "paletteContrast" : "palette", label)
				}`,
			);
			for (const setting of settings) {
				const values = { ...shown(setting), used: from ?? "" };
				if (setting.status !== "used") lines.push(`    ${t(`status.${setting.status}`, values)}`);
				if (setting.migratedTo !== undefined)
					lines.push(`    ${t("migrated", { ...values, migratedTo: String(setting.migratedTo) })}`);
				if (setting.convertedTo)
					lines.push(`    ${t("converted", { ...values, convertedTo: setting.convertedTo })}`);
			}
		}
	lines.push("", t("accentUse"));
	for (const { mode, ...values } of report.sharedAccent)
		lines.push(`  ${t("accentValues", { mode: t(`modeTitles.${mode}`), ...values })}`);
	for (const setting of report.noEffect)
		lines.push(
			`  ${t(setting.path === "design.colorButtonText" ? "noEffectButtonText" : "noEffectAccent", shown(setting))}`,
		);
	const { motionEntrance, motionStagger, slideTransition } = report.motion;
	const fonts = {
		pairing: t(`pairings.${report.typography.pairing as "sans" | "book" | "clear"}`),
		body: report.typography.body,
		headings: report.typography.headings,
	};
	lines.push(
		"",
		report.typography.setting
			? t("fontsSet", { ...fonts, ...shown(report.typography.setting) })
			: t("fontsDefault", fonts),
		t("motion", report.motion),
		...(motionEntrance !== "none" ? [`  ${t("motionEntranceLimits")}`] : []),
		...(motionStagger !== "none" && motionEntrance === "none"
			? [`  ${t("motionStaggerNone")}`]
			: []),
		...(slideTransition !== "none" ? [`  ${t("slideTransitionScope")}`] : []),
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
			...report.warnings.map(({ file, message }) => `  ${t("warning", { file, message })}`),
		);
	return `${lines.join("\n")}\n`;
}
