import { colorToHex } from "@praxity/shared-blocks/color-math";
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
		t("summary", { palette: report.palette, mode: t(`colorModes.${report.colorMode}`) }),
		report.sources.length > 1
			? t("sourcesLesson", { file: report.sources[1] })
			: t("sourcesCourse"),
		"",
		t("colours"),
	];
	for (const { role, modes } of report.colors)
		for (const { mode, authored, from, start, published, corrected } of modes) {
			const label = { role: t(`roles.${role}`), mode: t(`modes.${mode}`) };
			const used = authored.find((setting) => setting.path === from);
			const cited = used ?? authored[0];
			const line = used
				? corrected
					? t("correctedAuthored", { ...label, ...shown(used), published })
					: t("asAuthored", { ...label, ...shown(used) })
				: cited
					? t(
							typeof cited.value === "string" && colorToHex(cited.value)
								? "replaced"
								: "unsupported",
							{ ...label, ...shown(cited), start },
						)
					: t("palette", { ...label, start });
			lines.push(`  ${line}${!used && corrected ? ` ${t("alsoCorrected", { published })}` : ""}`);
		}
	lines.push("", t("accentUse"));
	for (const { mode, ...values } of report.sharedAccent)
		lines.push(`  ${t("accentValues", { mode: t(`modeTitles.${mode}`), ...values })}`);
	for (const setting of report.noEffect)
		lines.push(
			`  ${t(setting.path === "design.colorButtonText" ? "noEffectButtonText" : "noEffectAccent", shown(setting))}`,
		);
	lines.push(
		"",
		t("fonts", {
			pairing: t(`pairings.${report.typography.pairing as "sans" | "book" | "clear"}`),
			body: report.typography.body,
			headings: report.typography.headings,
		}),
		t("motion", report.motion),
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
