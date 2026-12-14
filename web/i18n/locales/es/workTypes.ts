import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "(Puedes pedirle a la IA que planifique los tipos de trabajo de tu equipo.)",
  editType: "Editar tipo",
  newType: "Añadir tipo",
  duplicateType: "Este ID ya está en uso. Elige otro o edita el tipo existente.",
  typeName: "Nombre del tipo",
  typeExample: "Ej. Revisión de diseño",
  typeIcon: "Icono",
  iconNames: {
    search: "Búsqueda", clipboard: "Lista de verificación", code: "Código", rocket: "Cohete",
    pen: "Pluma", megaphone: "Megáfono", palette: "Paleta", chart: "Gráfico",
    tag: "Etiqueta", file: "Documento", compass: "Brújula", flag: "Bandera",
    layers: "Capas", wrench: "Llave inglesa", messages: "Mensajes", calendar: "Calendario",
  },
  typeKey: "ID del tipo de trabajo",
  keyFormat: "Usa entre 1 y 80 letras minúsculas, dígitos, guiones o guiones bajos. Empieza con una letra o un dígito.",
  keyHint: "Los empleados de IA usan este ID al registrar su trabajo. Debe ser único en el grupo y no se puede cambiar después.",
  fixedKeyHint: "El ID no cambia aunque renombres el tipo.",
  enableType: "Activar este tipo",
  disabled: "Desactivado",
  edit: "Editar",
} satisfies typeof workTypes;
