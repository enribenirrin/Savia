# Savia · tus ahorros, con perspectiva

Savia es una aplicación web de finanzas personales para llevar tus **ingresos, gastos y ahorro** con una mirada tranquila. Está hecha en HTML, CSS y JavaScript sin dependencias, sin cuentas y sin servidores: todos los datos se quedan en tu navegador.

![Vista general de Savia](capturas/resumen.png)

## Cómo abrirla

Haz doble clic en **`index.html`**. La aplicación funciona directamente desde el archivo y guarda los datos en `localStorage` del navegador.

Si prefieres servirla desde un servidor local:

```powershell
python -m http.server 8080
```

Y abre `http://127.0.0.1:8080`.

> La primera vez verás una pantalla de bienvenida. Puedes añadir tu primer ingreso o cargar un mes de ejemplo desde ahí o desde **Ajustes → Datos de ejemplo**.

## Abrir en el móvil

### Opción rápida: misma Wi-Fi

1. Conecta el móvil y el ordenador a la **misma red Wi-Fi**.
2. Haz doble clic en **`Abrir-en-el-movil.bat`**.
3. La ventana mostrará una dirección parecida a `http://192.168.1.129:8080`. Ábrela en el navegador del móvil.
4. Si Windows pregunta si Python puede acceder a la red, elige **Redes privadas** y permite el acceso.

Deja esa ventana abierta mientras uses la app. Para parar el servidor, pulsa `Ctrl+C`.

> La dirección puede cambiar si el router asigna otra IP al ordenador. Además, los datos del móvil son independientes de los del PC: cada navegador guarda los suyos. Usa **Exportar/Importar datos** si quieres pasarlos de un dispositivo a otro.

### Opción recomendada para usarla siempre

Si no quieres depender de tener el PC encendido, publica la carpeta como web estática (por ejemplo en **Netlify Drop** o **GitHub Pages**). Al ser una app sin backend, basta con subir `index.html` y la carpeta `assets`. Tendrás una URL fija, podrás añadirla a la pantalla de inicio del móvil y no necesitarás el ordenador.

En ambos casos los datos se guardan en el navegador del teléfono, no en el servidor.

## Qué puedes hacer

- **Gastos mensuales** que se repiten para siempre (suscripciones) o solo durante un periodo: 3 meses, de junio a diciembre, hasta una fecha concreta. También **gastos puntuales** en una fecha.
- **Ingresos mensuales** fijos o temporales, además de **ingresos puntuales**.
- **Categorías** para ordenar los gastos. Puedes crearlas, cambiarles el icono y el color, o eliminarlas moviendo sus gastos a otra categoría.
- **Plan de ahorro** con una cantidad fija al mes o un porcentaje de tus ingresos (o de tus gastos). Savia calcula cuánto te queda disponible para gastar.
- **Cierre de mes**: guarda una foto del mes y suma a tu colchón lo que de verdad ha sobrado. El ahorro planificado y el sobrante quedan reflejados en la aportación.
- **Ahorro mensual y anual**: total acumulado, aportaciones por mes, plan anual, progreso y previsión de cierre.
- **Cierre automático opcional** en Ajustes: al abrir Savia se cierran los meses pasados que tengan movimientos.
- **Copias de seguridad**: exporta e importa todo tu espacio en un archivo JSON.
- Funciona en móvil, tablet y escritorio, con navegación inferior en pantallas pequeñas.

## Cómo se calcula el ahorro

Para cada mes:

```
Disponible = ingresos − gastos − ahorro planificado
Aportación al cerrar = máx(0, ingresos − gastos)
```

La aportación real es lo que queda después de los gastos. Si tu plan era 300 € y al final has gastado menos, el sobrante también se suma; si te has pasado del plan, la aportación baja. El cierre guarda una foto: si luego cambias movimientos de ese mes, reábrelo para recalcularlo.

El **plan anual** se calcula sumando el objetivo de cada mes del año (cantidad fija × 12, o el porcentaje sobre los ingresos/gastos previstos).

## Privacidad

- No hay cuentas, analítica ni peticiones a servidores externos.
- Los datos se guardan solo en el `localStorage` de este navegador.
- Si borras los datos del sitio o usas otro navegador, no estarán ahí. Usa **Ajustes → Exportar datos** para guardar una copia.

## Estructura

```
index.html              Interfaz y símbolos de iconos
assets/styles.css       Diseño, componentes y responsive
assets/engine.js        Motor de cálculo puro (céntimos, meses, cierres, ahorro)
assets/app.js           Vistas, formularios, modales, persistencia y eventos
Abrir-en-el-movil.bat   Lanza el servidor local para abrirla desde el móvil
servir-en-red.ps1       Servidor local y detección de la IP de la Wi-Fi
tests/engine.test.js    Pruebas del motor
capturas/               Capturas de la interfaz
```

## Pruebas

El motor se puede probar sin navegador:

```powershell
node tests/engine.test.js
```

Las pruebas cubren recurrencias, límites de fecha, gastos puntuales, porcentajes, cierres, déficit, resumen anual, categorías, importación y formato de importes.

## Detalles técnicos

- Los importes se guardan en **céntimos** para evitar errores de redondeo.
- Los meses se representan como `YYYY-MM`; los movimientos puntuales, como `YYYY-MM-DD`.
- Los cierres se guardan como una instantánea independiente del estado actual de los movimientos.
- No requiere instalación, compilación ni conexión a internet.
