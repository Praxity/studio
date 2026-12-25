export type Scorm2004Edition = "3rd" | "4th";

export interface WorkspaceConfig {
	name?: string;
	description?: string;
	defaultTheme?: string;
	defaultLocale?: string;
	lexicons?: Record<string, string>;
	[key: string]: unknown;
}

export interface ExportDiagnostic {
	lessonId: string;
	blockId?: string;
	pageTitle?: string;
	code?: string;
	message: string;
}
