export const previewMessages = {
	en: {
		exportAccessibilityBlocked:
			"Accessibility issues blocked export. Fix the reported issues, then try again.",
		sourceLocation: "{file}, line {line}, column {column}: {message}",
		identityReviewPending:
			"This course changed outside Studio, and some saved content was removed. Review the changes before you edit. Copy your text first if you want to keep it.",
		lessonErrors: {
			title: "Fix {count} errors in this course",
			titleOne: "Fix 1 error in this course",
			export: "You can’t export the course until you fix them.",
			exportOne: "You can’t export the course until you fix it.",
			line: "Line {line}",
			checkAgain: "Check again",
			openAnyway: "Open the preview anyway",
			openNote: "Parts with an error may look wrong or be missing.",
		},
	},
	fr: {
		exportAccessibilityBlocked:
			"Des problèmes d’accessibilité empêchent l’exportation. Corrigez les problèmes signalés, puis réessayez.",
		sourceLocation: "{file}, ligne {line}, colonne {column} : {message}",
		identityReviewPending:
			"Ce cours a été modifié hors de Studio, et du contenu enregistré a été retiré. Examinez les modifications avant de modifier. Copiez d’abord votre texte si vous voulez le garder.",
		lessonErrors: {
			title: "Corrigez {count} erreurs dans ce cours",
			titleOne: "Corrigez 1 erreur dans ce cours",
			export: "Vous ne pouvez pas exporter le cours tant qu’elles ne sont pas corrigées.",
			exportOne: "Vous ne pouvez pas exporter le cours tant qu’elle n’est pas corrigée.",
			line: "Ligne {line}",
			checkAgain: "Vérifier de nouveau",
			openAnyway: "Ouvrir l’aperçu quand même",
			openNote: "Les parties qui contiennent une erreur peuvent mal s’afficher ou être absentes.",
		},
	},
} as const;
