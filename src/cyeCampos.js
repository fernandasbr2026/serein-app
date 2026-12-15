// Catálogo de campos de CyE Consultores, copiado tal cual de campos.json del kit (2026-12-15).
export default {
  "_que_es": "Los campos que CyE recibe por cada trabajador. 'obligatorio' = sin él CyE no puede hacer el contrato, Previred o el registro en la DT (igual se recibe, pero vuelve en 'faltan'). Por instrucción de CyE son obligatorios todos los datos personales, el correo, la cuenta bancaria, el sueldo base, la fecha de vencimiento y todo lo que el contrato debe llevar según el artículo 10 del Código del Trabajo. Las fechas van AAAA-MM-DD; los montos en pesos, sin puntos; sí/no como true/false.",
  "trabajador": [
    {
      "campo": "rut",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "11.111.111-1",
      "para_que": "Identifica al trabajador en el contrato, Previred, el LRE y la DT. Se valida el dígito verificador."
    },
    {
      "campo": "nombres",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Ana María",
      "para_que": "Contrato y registro en la DT."
    },
    {
      "campo": "apellido_paterno",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Prueba",
      "para_que": "Contrato y registro en la DT."
    },
    {
      "campo": "apellido_materno",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Inventada",
      "para_que": "Contrato y registro en la DT. Si no tiene (extranjeros), escribir «-»."
    },
    {
      "campo": "fecha_nacimiento",
      "tipo": "fecha",
      "obligatorio": true,
      "ejemplo": "1990-05-20",
      "para_que": "Contrato, Previred (seguro de invalidez y sobrevivencia) y DT."
    },
    {
      "campo": "sexo",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "M",
        "F"
      ],
      "ejemplo": "F",
      "para_que": "Previred, LRE y DT."
    },
    {
      "campo": "nacionalidad",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Chilena",
      "para_que": "Contrato y DT. Extranjeros: país."
    },
    {
      "campo": "estado_civil",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "soltero(a)",
        "casado(a)",
        "conviviente civil",
        "viudo(a)",
        "divorciado(a)"
      ],
      "ejemplo": "soltero(a)",
      "para_que": "Contrato."
    },
    {
      "campo": "telefono",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "+56 9 1234 5678",
      "para_que": "Celular de 9 dígitos que empieza en 9. Mi DT no registra el contrato sin él."
    },
    {
      "campo": "email",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "ana.prueba@ejemplo.cl",
      "para_que": "Firma electrónica del contrato y envío de liquidaciones."
    },
    {
      "campo": "direccion",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Calle Falsa 123, depto 4",
      "para_que": "Contrato y DT. Calle y número."
    },
    {
      "campo": "comuna",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Maipú",
      "para_que": "Contrato, DT y Previred."
    },
    {
      "campo": "region",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Metropolitana",
      "para_que": "DT."
    },
    {
      "campo": "afp",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "Capital",
        "Cuprum",
        "Habitat",
        "Modelo",
        "PlanVital",
        "Provida",
        "Uno",
        "no cotiza (pensionado)"
      ],
      "ejemplo": "Modelo",
      "para_que": "Liquidación y Previred."
    },
    {
      "campo": "salud",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Fonasa",
      "para_que": "Liquidación y Previred. 'Fonasa' o el nombre de la isapre."
    },
    {
      "campo": "isapre_plan_uf",
      "tipo": "número",
      "obligatorio": false,
      "ejemplo": 0,
      "para_que": "Valor del plan en UF, solo si es isapre."
    },
    {
      "campo": "pensionado",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": false,
      "para_que": "Liquidación y Previred (cambia las cotizaciones)."
    },
    {
      "campo": "discapacidad",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": false,
      "para_que": "Inscrita en el Registro Nacional de la Discapacidad. Lo pide Mi DT al registrar el contrato y va al LRE. Es un dato sensible."
    },
    {
      "campo": "pension_invalidez",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": false,
      "para_que": "Lo pide Mi DT y va al LRE. Es un dato sensible."
    },
    {
      "campo": "cambio_domicilio",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": false,
      "para_que": "Si se cambió de domicilio para tomar este trabajo. Lo pide Mi DT."
    },
    {
      "campo": "banco",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "BancoEstado",
      "para_que": "Pago del sueldo."
    },
    {
      "campo": "tipo_cuenta",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "corriente",
        "vista",
        "rut",
        "ahorro"
      ],
      "ejemplo": "rut",
      "para_que": "Pago del sueldo."
    },
    {
      "campo": "numero_cuenta",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "11111111",
      "para_que": "Pago del sueldo."
    }
  ],
  "contrato": [
    {
      "campo": "cargo",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Ayudante de revestimiento",
      "para_que": "Contrato, LRE y DT."
    },
    {
      "campo": "funciones",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Preparar superficies y aplicar revestimientos según indicaciones del supervisor.",
      "para_que": "Contrato: la naturaleza de los servicios (art. 10 N° 3 del Código del Trabajo)."
    },
    {
      "campo": "fecha_inicio",
      "tipo": "fecha",
      "obligatorio": true,
      "ejemplo": "2026-12-15",
      "para_que": "Contrato, Previred y DT."
    },
    {
      "campo": "tipo",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "indefinido",
        "plazo_fijo",
        "obra"
      ],
      "ejemplo": "plazo_fijo",
      "para_que": "Contrato y DT."
    },
    {
      "campo": "fecha_termino",
      "tipo": "fecha",
      "obligatorio": "si no es indefinido",
      "ejemplo": "2027-01-31",
      "para_que": "Vencimiento del contrato a plazo fijo; en obra o faena, la fecha estimada de término."
    },
    {
      "campo": "obra",
      "tipo": "texto",
      "obligatorio": "si es obra",
      "ejemplo": "Revestimiento estanque N° 3, Faena Ejemplo",
      "para_que": "Contrato por obra o faena: qué obra."
    },
    {
      "campo": "sueldo_base",
      "tipo": "número",
      "obligatorio": true,
      "ejemplo": 600000,
      "para_que": "Contrato y liquidación. Pesos al mes (o por día u hora si tipo_sueldo lo dice)."
    },
    {
      "campo": "tipo_sueldo",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "mensual",
        "dia",
        "hora"
      ],
      "ejemplo": "mensual",
      "para_que": "Contrato y liquidación: forma y período de pago (art. 10 N° 4 del Código del Trabajo)."
    },
    {
      "campo": "horas_semanales",
      "tipo": "número",
      "obligatorio": true,
      "ejemplo": 42,
      "para_que": "Contrato y DT. Máximo legal 42 desde el 26-04-2026."
    },
    {
      "campo": "distribucion_jornada",
      "tipo": "texto",
      "obligatorio": "sí (o el turno)",
      "ejemplo": "Lunes a viernes 08:00 a 17:00, colación 13:00 a 14:00",
      "para_que": "Contrato: días y horario de trabajo y colación (art. 10 N° 5 del Código del Trabajo)."
    },
    {
      "campo": "turno",
      "tipo": "texto",
      "obligatorio": "si trabaja por turnos",
      "ejemplo": "7x7",
      "para_que": "Jornada excepcional o por turnos, si corresponde."
    },
    {
      "campo": "gratificacion",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "art50",
        "art47",
        "no"
      ],
      "ejemplo": "art50",
      "para_que": "Contrato y liquidación. art50 = 25% de lo devengado con tope de 4,75 ingresos mínimos al año; art47 = 30% de la utilidad."
    },
    {
      "campo": "colacion",
      "tipo": "número",
      "obligatorio": false,
      "ejemplo": 50000,
      "para_que": "Asignación de colación mensual (no imponible)."
    },
    {
      "campo": "movilizacion",
      "tipo": "número",
      "obligatorio": false,
      "ejemplo": 40000,
      "para_que": "Asignación de movilización mensual (no imponible)."
    },
    {
      "campo": "otros_haberes",
      "tipo": "lista",
      "obligatorio": false,
      "ejemplo": [
        {
          "nombre": "Bono de faena",
          "monto": 80000,
          "imponible": true
        }
      ],
      "para_que": "Contrato y liquidación."
    },
    {
      "campo": "lugar_trabajo",
      "tipo": "texto",
      "obligatorio": true,
      "ejemplo": "Faena Ejemplo, Antofagasta",
      "para_que": "Contrato y DT: dirección o faena y comuna."
    },
    {
      "campo": "centro_costo",
      "tipo": "texto",
      "obligatorio": false,
      "ejemplo": "Faena Ejemplo",
      "para_que": "Contabilidad."
    },
    {
      "campo": "firmado",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": false,
      "para_que": "Solo cuando ustedes mandan el contrato hecho (tipo 'contrato'): true si ya viene firmado por las dos partes; false si CyE debe hacerlo firmar con firma electrónica."
    },
    {
      "campo": "observaciones",
      "tipo": "texto",
      "obligatorio": false,
      "ejemplo": "",
      "para_que": "Lo que CyE deba saber."
    }
  ],
  "anexo": [
    {
      "campo": "tipo",
      "tipo": "texto",
      "obligatorio": true,
      "valores": [
        "renovacion",
        "indefinido",
        "sueldo",
        "cargo",
        "jornada",
        "lugar",
        "otro"
      ],
      "ejemplo": "renovacion",
      "para_que": "Registro del anexo en la DT."
    },
    {
      "campo": "fecha",
      "tipo": "fecha",
      "obligatorio": true,
      "ejemplo": "2027-01-25",
      "para_que": "Fecha en que se firma el anexo."
    },
    {
      "campo": "vigencia_desde",
      "tipo": "fecha",
      "obligatorio": false,
      "ejemplo": "2027-02-01",
      "para_que": "Desde cuándo rige el cambio."
    },
    {
      "campo": "nueva_fecha_termino",
      "tipo": "fecha",
      "obligatorio": "si es renovacion",
      "ejemplo": "2027-04-30",
      "para_que": "Nuevo vencimiento."
    },
    {
      "campo": "nuevo_sueldo",
      "tipo": "número",
      "obligatorio": "si es sueldo",
      "ejemplo": 650000,
      "para_que": "Liquidación."
    },
    {
      "campo": "nuevo_cargo",
      "tipo": "texto",
      "obligatorio": "si es cargo",
      "ejemplo": "Maestro revestidor",
      "para_que": "LRE y DT."
    },
    {
      "campo": "nuevas_horas",
      "tipo": "número",
      "obligatorio": "si es jornada",
      "ejemplo": 40,
      "para_que": "DT."
    },
    {
      "campo": "descripcion",
      "tipo": "texto",
      "obligatorio": false,
      "ejemplo": "Se renueva el contrato hasta el 30-04-2027.",
      "para_que": "Qué cambia, en palabras."
    },
    {
      "campo": "firmado",
      "tipo": "sí/no",
      "obligatorio": false,
      "ejemplo": true,
      "para_que": "true si ya viene firmado; false si CyE debe hacerlo firmar."
    }
  ],
  "documento": [
    {
      "campo": "nombre",
      "tipo": "texto",
      "obligatorio": "si se manda PDF",
      "ejemplo": "Contrato Ana Prueba.pdf",
      "para_que": "Nombre del archivo."
    },
    {
      "campo": "tipo_mime",
      "tipo": "texto",
      "obligatorio": false,
      "ejemplo": "application/pdf",
      "para_que": "Solo PDF."
    },
    {
      "campo": "base64",
      "tipo": "texto",
      "obligatorio": "si se manda PDF",
      "ejemplo": "JVBERi0xLjQK...",
      "para_que": "El PDF en base64. Máximo 10 MB. Obligatorio en tipo 'contrato' y 'anexo'."
    }
  ]
}
