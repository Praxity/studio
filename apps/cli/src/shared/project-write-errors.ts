export function projectPlainStoreMessage(path: string, locale: "en" | "fr"): string {
	const backup = ".praxity-linked-backup";
	const copy = ".praxity-plain-copy";
	const shell = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;
	const powershell = (value: string) => `'${value.replaceAll("'", "''")}'`;
	const commands = `macOS / Linux Terminal:\ncp -R -L ${shell(path)} ${shell(copy)}\nmv ${shell(path)} ${shell(backup)}\nmv ${shell(copy)} ${shell(path)}\nWindows PowerShell:\nCopy-Item -LiteralPath ${powershell(path)} -Destination ${powershell(copy)} -Recurse -ErrorAction Stop\nMove-Item -LiteralPath ${powershell(path)} -Destination ${powershell(backup)} -ErrorAction Stop\nMove-Item -LiteralPath ${powershell(copy)} -Destination ${powershell(path)} -ErrorAction Stop`;
	return locale === "fr"
		? `Studio a besoin d'une copie ordinaire de ${path}. Les liens, les fichiers spéciaux, les fichiers avec plusieurs liens physiques et les chemins sur un autre volume ne peuvent pas stocker les identités.\n1. Fermez Studio. Ouvrez le Terminal ou PowerShell dans le dossier du projet.\n2. Vérifiez que ${backup} et ${copy} n'existent pas. Sinon, choisissez des noms inutilisés dans les commandes.\n3. Exécutez les trois commandes de votre plateforme dans l'ordre. Arrêtez-vous si une commande échoue. Elles copient le contenu, déplacent le chemin lié hors du stockage des identités, puis donnent à la copie le nom original.\n${commands}\n4. Conservez ${backup} et sa cible. Rouvrez Studio.`
		: `Studio needs a plain copy of ${path}. Links, special files, hard-linked files and paths on another volume cannot store identity.\n1. Close Studio. Open Terminal or PowerShell in the project folder.\n2. Check that ${backup} and ${copy} do not exist. Otherwise, choose unused names in the commands.\n3. Run the three commands for your platform in order. Stop if any command fails. They copy the contents, move the linked path out of identity storage, then give the copy the original name.\n${commands}\n4. Keep ${backup} and its target. Reopen Studio.`;
}

export function projectPlainStorePath(error: unknown): string | undefined {
	const ref = (error as { messageRef?: { key?: unknown; args?: { path?: unknown } } } | null)
		?.messageRef;
	return ref?.key === "desktop.identity.plainStoreRequired" && typeof ref.args?.path === "string"
		? ref.args.path
		: undefined;
}

export class ProjectPlainStoreError extends Error {
	readonly code = "EIDENTITY";
	readonly messageRef;
	constructor(path: string) {
		super(projectPlainStoreMessage(path, "en"));
		this.messageRef = { key: "desktop.identity.plainStoreRequired" as const, args: { path } };
	}
}

export function projectIdentityRecoveryMessage(locale: "en" | "fr"): string {
	return locale === "fr"
		? "Studio ne trouve pas .praxity/identity/course.json pour un cours existant. Pour conserver les identifiants des blocs, restaurez les fichiers manquants ou corrompus. Restaurez le dossier complet .praxity/identity/ depuis une sauvegarde, puis rouvrez le cours. Les dossiers .praxity-write-* peuvent contenir des copies : utilisez praxity recovery list <project-dir>, puis praxity recovery extract <project-dir> <archive> <new-directory> pour les examiner et les conserver. Pour chaque fichier choisi, utilisez praxity recovery restore <project-dir> <archive> original <path> pour restaurer la copie originale, ou remplacez original par replacement pour la copie de remplacement. La restauration conserve l'archive et sauvegarde les octets remplacés. Une archive peut ne pas contenir tous les fichiers nécessaires. Les fichiers existants dans .praxity/review sont conserv\u00e9s ; les modifications n'en \u00e9crivent plus. Si narration.yaml, .praxity/review ou .praxity/content-identity.json existe sans course.json, restaurez aussi les fichiers d'identité correspondants. Supprimer une archive avec praxity recovery resolve <project-dir> <archive> ne restaure aucun fichier et ne supprime pas ces obstacles. Nouvelle identité volontaire : copiez course.yaml, les sources .prax et les ressources dans un nouveau dossier, sans .praxity/, narration.yaml ni les dossiers .praxity-write-*. Les identifiants des blocs seront nouveaux. Conservez le dossier original. Dans le dossier original, n'utilisez resolve qu'après restauration ou si aucune identité conservée n'est nécessaire. Réessayer sans fichiers d'identité ni obstacles crée de nouveaux identifiants de blocs."
		: "Identity: missing .praxity/identity/course.json for an established course. To keep block IDs, restore the missing or corrupt files. Restore the complete .praxity/identity/ folder from a backup, then reopen. Retained .praxity-write-* folders may contain copies: use praxity recovery list <project-dir>, then praxity recovery extract <project-dir> <archive> <new-directory> to inspect and preserve them. For each chosen file, use praxity recovery restore <project-dir> <archive> original <path> to restore its original copy, or replace original with replacement for its replacement copy. Restore keeps the archive and backs up displaced bytes. An archive may not contain every required file. Existing .praxity/review evidence is kept; edits no longer write it. If narration.yaml, .praxity/review or .praxity/content-identity.json exists without course.json, restore the corresponding identity files too. Removing an archive with praxity recovery resolve <project-dir> <archive> restores no files and does not clear those fences. Deliberate new identity: copy course.yaml, .prax sources and assets into a new folder without .praxity/, narration.yaml or .praxity-write-* folders. Block IDs will be new. Keep the original folder. In the original folder, use resolve only after restoration or when no retained identity is needed. Retrying without identity files or fences creates new block IDs.";
}

export function identityConflictMarkerFile(error: unknown): string | undefined {
	const ref = (
		error as { messageRef?: { key?: unknown; args?: { reason?: unknown; path?: string } } } | null
	)?.messageRef;
	return ref?.key === "desktop.identity.invalidFile" &&
		ref.args?.reason === "Identity: conflict markers"
		? ref.args.path
		: undefined;
}

function identityConflictMarkerMessage(path: string, locale: "en" | "fr"): string {
	if (path === ".praxity/identity/course.json")
		return locale === "fr"
			? `Les deux branches ont des identifiants de cours différents, et les réponses enregistrées des apprenants sont liées aux identifiants de la branche publiée. Studio ne peut pas fusionner ces deux séries d'identifiants. Aucun fichier modifié. Pour garder les identifiants d'une branche :
1. Copiez hors du dossier du cours tout travail de cette fusion ou de ce rebase que vous voulez garder. L'étape 2 le supprime.
2. Exécutez git status. Cette commande indique si une fusion ou un rebase est en cours. Pour arrêter une fusion, exécutez :
   git merge --abort
   Pour arrêter un rebase, exécutez :
   git rebase --abort
3. Passez à la branche qui a servi à publier le cours. Si aucune des deux n'est publiée, prenez l'une ou l'autre.
4. Refaites-y les changements de l'autre branche dans les fichiers .prax, puis exécutez praxity identity init <course>. Ne fusionnez pas de nouveau l'autre branche, car le même conflit reviendrait.
Si la fusion est déjà enregistrée dans un commit, l'étape 2 n'a aucun effet. Si cette fusion est votre dernier commit et que vous ne l'avez pas envoyée (push), exécutez plutôt cette commande à l'étape 2 :
   git reset --keep HEAD~1
Sinon, restaurez le dossier .praxity/identity/ complet depuis une sauvegarde.`
			: `The two branches have different course IDs, and learners' saved answers belong to the IDs of the published branch. Studio can't merge the two sets of IDs. No files changed. To keep the IDs of one branch:
1. Copy any work you want to keep from this merge or rebase to a folder outside the course. Step 2 discards it.
2. Run git status. It says whether a merge or a rebase is under way. To stop a merge, run:
   git merge --abort
   To stop a rebase, run:
   git rebase --abort
3. Switch to the branch the course was published from. If neither branch is published, either one will do.
4. Make the other branch's changes again there in the .prax files, then run praxity identity init <course>. Don't merge the other branch again, because the same conflict comes back.
If the merge is already committed, step 2 does nothing. If that merge is your latest commit and you haven't pushed it, run this command instead of step 2:
   git reset --keep HEAD~1
Otherwise, restore the complete .praxity/identity/ folder from a backup.`;
	return locale === "fr"
		? `Git a laissé des marqueurs de conflit dans les fichiers de .praxity/identity/. Aucun fichier modifié. Ne corrigez pas ces fichiers à la main.
Pendant un git merge qui n'est pas encore enregistré dans un commit, résolvez d'abord les conflits dans les fichiers .prax, puis exécutez praxity identity merge <course>. Cette commande réécrit les fichiers d'identité à partir des deux branches.
Pendant un rebase, un cherry-pick, une fusion squash ou un git stash pop, cette commande ne peut pas fonctionner. Arrêtez l'opération et intégrez les changements avec git merge.
Si la fusion est votre dernier commit et que vous ne l'avez pas envoyée (push), exécutez cette commande, puis refaites la fusion :
   git reset --keep HEAD~1
Sinon, restaurez le dossier .praxity/identity/ complet depuis une sauvegarde.`
		: `Git left conflict markers in the files in .praxity/identity/. No files changed. Do not fix these files by hand.
During a git merge that isn't committed yet, first resolve any conflicts in the .prax files, then run praxity identity merge <course>. It rewrites the identity files from both branches.
During a rebase, cherry-pick, squash merge or git stash pop, that command can't run. Stop the operation and bring the changes in with git merge.
If the merge is already committed, is your latest commit and isn't pushed, run this command, then merge again:
   git reset --keep HEAD~1
Otherwise, restore the complete .praxity/identity/ folder from a backup.`;
}

export function projectIdentityRecoveryAdvice(
	error: unknown,
	locale: "en" | "fr",
): string | undefined {
	const seen = new Set<unknown>();
	while (error && !seen.has(error)) {
		seen.add(error);
		if ((error as { code?: unknown }).code === "EIDENTITY_CANONICAL_VERSION")
			return locale === "fr"
				? "Ce stockage d'identité utilise la version canonique 2. Ouvrez-le avec une version de Studio qui prend en charge la correspondance de version 2. Conservez les fichiers d'identité. Aucun fichier modifié."
				: "This identity store uses canonical version 2. Open it with a Studio version that supports version-2 matching. Keep the identity files. No files changed.";
		const file = identityConflictMarkerFile(error);
		if (file !== undefined) return identityConflictMarkerMessage(file, locale);
		const ref = (error as { messageRef?: { key?: unknown } }).messageRef;
		if (ref?.key === "desktop.identity.missingEstablished")
			return projectIdentityRecoveryMessage(locale);
		error = error instanceof Error ? error.cause : undefined;
	}
	return undefined;
}

export class PlainYamlRequiredError extends Error {
	readonly code = "EPLAINYAML";
	constructor(cause?: unknown) {
		super(
			"Plain YAML required: this legacy edit cannot preserve this file exactly. Use a single mapping document without anchors, aliases, flow comments or trailing commas. No files were changed.",
			{ cause },
		);
	}
}

export class ProjectFileBusyError extends Error {
	readonly code = "EFILEBUSY";
	constructor(cause: unknown) {
		super("File is in use by another program. Try saving again.", { cause });
	}
}

export function isProjectFileBusyError(error: unknown): boolean {
	return (
		(error as { code?: string } | null)?.code === "EFILEBUSY" ||
		/file is in use by another program/i.test(String(error))
	);
}

export function projectPermissionMessage(locale: "en" | "fr"): string {
	return locale === "fr"
		? "Studio ne peut pas enregistrer lorsque le modèle de permissions de Node est activé, car il bloque la synchronisation des fichiers qui protège les enregistrements. Relancez sans --permission."
		: "Studio can't save while Node's permission model is on, because it blocks the file sync that keeps saves safe. Run without --permission.";
}

export class ProjectPermissionError extends Error {
	readonly name = "ProjectPermissionError";
	readonly code = "EPERMISSIONMODEL";
	constructor() {
		super(projectPermissionMessage("en"));
	}
}

export class ProjectBusyError extends Error {
	readonly code = "EPROJECTBUSY";
	constructor() {
		super("Project is busy in another Studio window or process. Try again.");
	}
}

export class ProjectReadAdmissionChangedError extends ProjectBusyError {}

export class ProjectFilesystemUnsupportedError extends Error {
	readonly code = "EPROJECTFILESYSTEM";
	constructor(cause: unknown) {
		super(
			"This project folder cannot create hard links. Move the project to a filesystem that supports hard links.",
			{ cause },
		);
	}
}

export class ProjectRecoveryRequiredError extends Error {
	readonly code = "ERECOVERYREQUIRED";
	constructor() {
		super(
			'Project recovery required. A save or the next write will recover the interrupted transaction. Reopen the course in Studio or run praxity recovery run "<project-dir>" with this course folder. Read-only access leaves every file unchanged.',
		);
	}
}

export function isProjectBusyError(error: unknown): boolean {
	return (
		(error as { code?: string } | null)?.code === "EPROJECTBUSY" ||
		/project is busy in another Studio window or process/i.test(String(error))
	);
}

export class ProjectLockCacheOverlapError extends Error {
	readonly code = "ELOCKCACHE";
	constructor() {
		super(
			"Project paths must stay outside the private lock cache. Choose a separate project folder.",
		);
	}
}

export function projectReadErrorKey(
	error: unknown,
):
	| "projectBusy"
	| "projectReadError"
	| "privateLockCache"
	| "fileBusy"
	| "projectRecoveryConflict"
	| "projectRecoveryRequired"
	| "projectFilesystemUnsupported"
	| "plainStoreRequired"
	| "plainYamlRequired" {
	if (projectPlainStorePath(error) !== undefined) return "plainStoreRequired";
	if (
		(error as { code?: string } | null)?.code === "EPROJECTFILESYSTEM" ||
		/project folder cannot create hard links/i.test(String(error))
	)
		return "projectFilesystemUnsupported";
	if (
		(error as { code?: string } | null)?.code === "ERECOVERYREQUIRED" ||
		/Project recovery required/i.test(String(error))
	)
		return "projectRecoveryRequired";
	if (
		(error as { code?: string } | null)?.code === "EPLAINYAML" ||
		/Plain YAML required/i.test(String(error))
	)
		return "plainYamlRequired";
	if (
		(error as { code?: string } | null)?.code === "EPROJECTRECOVERY" ||
		/project (?:recovery|rollback) conflict|recovery copies retained/i.test(String(error))
	)
		return "projectRecoveryConflict";
	if (
		(error as { code?: string } | null)?.code === "ELOCKCACHE" ||
		/private lock cache/i.test(String(error))
	)
		return "privateLockCache";
	if (isProjectFileBusyError(error)) return "fileBusy";
	return isProjectBusyError(error) ? "projectBusy" : "projectReadError";
}

export interface ProjectWriteResult {
	cleanupError?: string;
}

export class NarrationTargetUnresolvedError extends Error {
	readonly code = "narration_target_unresolved";
	constructor(readonly source: string) {
		super("Invalid narration.yaml v2: target identity or role");
	}
}

export function narrationTargetUnresolvedMessage(locale: "en" | "fr"): string {
	return locale === "fr"
		? "Corrigez le bloc avant de modifier sa narration. Le texte de votre script est conservé."
		: "Fix the block before editing its narration. Your script text is kept.";
}
