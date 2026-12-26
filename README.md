# Portal
Pagina principal de infomación de la estucela profesional de biología

# Arquitectura del sitio:
## Pagina principal:
### Información general:
- Mensaje aleatorio en informacion del sitio
- Anuncios importantes para la facultad
- Linea de tiempo vinculada con el cronograma academico
#### Redireccion a centros federados:
  - Funciones del centro federado
  - Centro Federado Actual
    - Contacto
    - Foto de los principales representantes
    - Contactos
    - Funcion
#### Malla Curricular
  - Informacion de la malla 2018
  - Informacion de la malla 2024
#### Cronograma Academico
  - Los asuntos academicos y organizacion general
  - Backend con la representacion del index
#### Casilleros
  - Lindo :3 
---
## Cosas a majorar
Se nescesita mejorar el footer, cambiar los icons, colocar un mapa de referencia, cambiar los chars y darle una buena lavada de cara.
Es nescesario colocar chars y metatargs mas correctos con cada alineacion de google
Quitar lo de pagina en chamba y publicar los resultados actuales.

---

## Futuros commits 
-Seccion de comentarios
#### Redireccion Asuntos academicos y proyeccion social:
  - Ambito laboral
  - Practicas y convenios
  - EXPOBIO (quiza algun mensaje flotante que rediriga al sitio de inscripcion)
  - Beneficios y Becas
#### Redireccion a manual de supervivencia:
  - Consulta de profes
  - Calendarios
  - Porcentaje de aprobacion
  - Progreso del semestre
<<<<<<< HEAD
#### Consulta de tramites

## Backends (Google Apps Script · clasp · solo JSON)
Ningún Apps Script sirve HTML: todo el front se gestiona aquí (GitHub Pages).
Las carpetas `servicios/*_appscript/` están ignoradas por `.gitignore` y se
sincronizan localmente con `clasp` (ver su README).

| Servicio | Script ID | Front en el portal | URL `/exec` |
| -------- | --------- | ------------------ | ----------- |
| Comentarios | `1c4tC-Ico3jvm74pXEDbkxlK3Vm2y_RTbO2Q7U6puAcmAPCvJJbelPgcO` | `index.html` → `js/comentarios.js` | `AKfycbzIGxBHDcbtJAySBVZIR1uz96OEqsps6bpjEE-TEeuEL0nMce52LIQroT6WaOmM6r6A-A` |
| Casilleros | `1vaNec9bqkKgoMCVKMMZDclVoGM0n1nTvlWelrrMWbxy7hSEO0h2EpiqR` | `servicios/casilleros.html` + `servicios/casilleros-admin.html` (gestor) | `AKfycbyXvPUBKZwZpWFwHyMY94TWCuX-cpJpCAtQTKyBTy4rgvjbZVXI6b02UySSpjtT2--0` |
| Visitas | ver `servicios/visitas_appscript/README.md` | `js/visitas.js` | ver README |

Tras `clasp push` en alguna carpeta, actualizar su implementación con
`clasp deploy -i <ID de implementación>` para mantener las mismas URLs `/exec`.
