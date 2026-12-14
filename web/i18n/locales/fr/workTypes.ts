import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "(L’IA peut définir les types de travail de votre équipe.)",
  editType: "Modifier le type",
  newType: "Ajouter un type",
  duplicateType: "Cet identifiant est déjà utilisé. Choisissez-en un autre ou modifiez le type existant.",
  typeName: "Nom du type",
  typeExample: "Ex. Revue de conception",
  typeIcon: "Icône",
  iconNames: {
    search: "Recherche", clipboard: "Liste de contrôle", code: "Code", rocket: "Fusée",
    pen: "Stylo", megaphone: "Mégaphone", palette: "Palette", chart: "Graphique",
    tag: "Étiquette", file: "Document", compass: "Boussole", flag: "Drapeau",
    layers: "Calques", wrench: "Clé à molette", messages: "Messages", calendar: "Calendrier",
  },
  typeKey: "Identifiant du type de travail",
  keyFormat: "Utilisez de 1 à 80 lettres minuscules, chiffres, tirets ou tirets bas. Commencez par une lettre ou un chiffre.",
  keyHint: "Les employés IA utilisent cet identifiant pour consigner leur travail. Il doit être unique dans ce groupe et ne pourra plus être modifié.",
  fixedKeyHint: "Cet identifiant reste le même si vous renommez le type.",
  enableType: "Activer ce type",
  disabled: "Désactivé",
  edit: "Modifier",
} satisfies typeof workTypes;
