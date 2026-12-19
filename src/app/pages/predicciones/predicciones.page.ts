import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule, ToastController } from '@ionic/angular';
import { Chart } from 'chart.js';
import { EtlService } from 'src/app/core/services/etl.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { PrediccionService } from 'src/app/core/services/prediccion.service';
import { OcupacionService } from 'src/app/core/services/ocupacion.service';


// Colores de ejes y textos de los gráficos sobre fondo blanco (paleta Material 3 del rediseño).
const EJE_TICK = '#41484D';
const EJE_GRID = 'rgba(17, 20, 22, 0.08)';
const LEYENDA = '#41484D';
const TITULO_CHART = '#191C1E';

// Colores de datos (mockup M3): navy = tendencia/predicho, teal = acento, rojo = valor real.
const C_NAVY = '#0B4F6C';
const C_NAVY_FILL = 'rgba(11, 79, 108, 0.12)';
const C_TEAL = '#0F766E';
const C_XGB = '#D97706';
const C_BASELINE = '#94A3B8';
const C_ACTUAL = '#DC2626';

@Component({
  selector: 'app-predicciones',
  templateUrl: './predicciones.page.html',
  styleUrls: ['./predicciones.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule]
})
export class PrediccionesPage implements OnInit {
  // ==========================================
  // PREDICCIÓN POR FERIADO (protagonista)
  // ==========================================
  // Catálogo de feriados nacionales de Ecuador. Los fijos tienen mes/día; los movibles
  // (Carnaval, Semana Santa) se calculan a partir del Domingo de Pascua. 'conDatos' indica si
  // ese feriado tiene datos históricos recolectados que respaldan la estimación.
  // 'nombreBD' = nombre canónico en la tabla `feriados` del backend (utils/feriados.js). Permite
  // unir la predicción del front con el dato REAL que devuelve /ocupacion/por-feriado-anio.
  private readonly FERIADOS_CAT: Array<any> = [
    { id: 'anio-nuevo',   nombre: 'Año Nuevo (1 ene)',                        tipo: 'fijo',   mes: 1,  dia: 1,  dur: 1, conDatos: false, nombreBD: 'Fin de Año' },
    { id: 'carnaval',     nombre: 'Carnaval',                                 tipo: 'pascua', ini: -49, fin: -46,        conDatos: true,  nombreBD: 'Carnaval' },
    { id: 'semana-santa', nombre: 'Semana Santa',                             tipo: 'pascua', ini: -3,  fin: 0,          conDatos: true,  nombreBD: 'Semana Santa' },
    { id: 'trabajo',      nombre: 'Día del Trabajador (1 may)',               tipo: 'fijo',   mes: 5,  dia: 1,  dur: 1, conDatos: true,  nombreBD: 'Día del Trabajador' },
    { id: 'pichincha',    nombre: 'Batalla de Pichincha (24 may)',            tipo: 'fijo',   mes: 5,  dia: 24, dur: 1, conDatos: false, nombreBD: null },
    { id: 'agosto',       nombre: 'Primer Grito de Independencia (10 ago)',   tipo: 'fijo',   mes: 8,  dia: 10, dur: 1, conDatos: true,  nombreBD: 'Primer Grito de la Independencia' },
    { id: 'guayaquil',    nombre: 'Independencia de Guayaquil (9 oct)',       tipo: 'fijo',   mes: 10, dia: 9,  dur: 1, conDatos: false, nombreBD: null },
    { id: 'difuntos',     nombre: 'Difuntos e Independencia de Cuenca (2–3 nov)', tipo: 'fijo', mes: 11, dia: 2, dur: 2, conDatos: true,  nombreBD: 'Día de los Difuntos' },
    { id: 'navidad',      nombre: 'Navidad (25 dic)',                         tipo: 'fijo',   mes: 12, dia: 25, dur: 1, conDatos: false, nombreBD: 'Navidad' }
  ];

  feriadoSel: string = 'carnaval';
  anioSel: number = new Date().getFullYear() + 1;
  aniosDisponibles: number[] = [];

  // Vista de la sección protagonista: por feriado o proyección anual.
  modoHero: 'feriado' | 'anual' = 'feriado';

  prediciendoFeriado: boolean = false;
  resultadoFeriado: any = null;
  resultadoFeriadoNombre: string = '';
  resultadoFeriadoAnio: number = 0;
  feriadoMin: number = 0;
  feriadoMax: number = 0;
  chartFeriado: any = null;

  // ==========================================
  // PROYECCIÓN ANUAL (con banda de confianza)
  // ==========================================
  anioProyeccion: number = new Date().getFullYear() + 1;
  proyectandoAnio: boolean = false;
  resultadoAnual: any = null;
  chartAnual: any = null;

  // Catálogo simplificado para el <ion-select> del template. Se calcula UNA sola vez en ngOnInit
  // (no como getter) para no recrear el arreglo en cada ciclo de detección de cambios.
  feriadosCatalogo: Array<{ id: string; nombre: string; conDatos: boolean }> = [];

  // Info del feriado seleccionado (se recalcula solo al cambiar feriado/año, no en cada ciclo).
  feriadoInfo: { nombre: string; conDatos: boolean; rangoTexto: string } | null = null;

  // ==========================================
  // RESUMEN SOLO LECTURA (Administrador / Investigador)
  // Predicción de TODOS los feriados a la vez, sin selectores (no entrenan, solo ven).
  // ==========================================
  // Por cada feriado CON datos: su ocupación real del año en curso vs la predicha del próximo año.
  resumenFeriados: Array<{ id: string; nombre: string; real: number | null; pred: number | null; delta: number | null }> = [];
  cargandoResumen: boolean = false;
  anioReal: number = 0;   // año con datos reales (el actual)
  anioPred: number = 0;   // año pronosticado (el siguiente)
  chartsResumen: { [id: string]: any } = {};

  // ==========================================
  // ESTADOS DE CARGA
  // ==========================================
  entrenando: boolean = false;
  cargandoHistoricas: boolean = false;
  modeloListo: boolean = false;

  // ==========================================
  // DATOS DE COMPARACIÓN Y VALIDACIÓN
  // ==========================================
  metricas: any = null;
  comparacion: any = null;
  prediccionesHistoricas: any[] = [];

  modeloUsado: string = 'Modelo ML';
  precisionModelo: number = 0;
  precisionPromedio: number = 0;
  errorPromedio: number = 0;
  totalRegistrosAnalizados: number = 0;

  // ==========================================
  // CHARTS
  // ==========================================
  chartComparacion: any = null;
  chartHistoricas: any = null;

  constructor(
    private etlService: EtlService,
    private authService: AuthService,
    private prediccionService: PrediccionService,
    private ocupacionService: OcupacionService,
    private toastController: ToastController
  ) { }

  // ==========================================
  // GETTERS
  // ==========================================
  get isAdmin(): boolean {
    return this.authService.isAdmin();
  }

  get isSuperAdmin(): boolean {
    return this.authService.isSuperAdmin();
  }

  // Administrador "puro" (no Super Administrador): no entrena modelos (eso es solo del
  // Super Administrador), pero SÍ puede ver las predicciones y el sustento.
  get esSoloAdmin(): boolean {
    return this.isAdmin && !this.isSuperAdmin;
  }

  get isInvestigador(): boolean {
    return this.authService.isInvestigador();
  }

  // Puede VER predicciones y sustento: todos los roles menos Encuestador
  // (Super Administrador = 0, Administrador = 1, Investigador = 2).
  get puedeVer(): boolean {
    return this.isAdmin || this.isInvestigador;
  }

  // ==========================================
  // NGONINIT — el tablero carga solo
  // ==========================================
  ngOnInit() {
    // Años disponibles para predecir feriados: desde el año actual hasta +4.
    const anioActual = new Date().getFullYear();
    this.aniosDisponibles = [anioActual, anioActual + 1, anioActual + 2, anioActual + 3, anioActual + 4];

    // Catálogo e info del feriado: se calculan una sola vez aquí (no en getters del template).
    this.feriadosCatalogo = this.FERIADOS_CAT.map(f => ({ id: f.id, nombre: f.nombre, conDatos: f.conDatos }));

    // Selecciona automáticamente el PRÓXIMO feriado CON DATOS (para que el tablero abra mostrando
    // una predicción con respaldo real, no un feriado "sin datos históricos" como Navidad/Año Nuevo).
    this.seleccionarProximoFeriado();
    this.actualizarFeriadoInfo();

    if (this.puedeVer) {
      // Carga métricas/comparación del modelo (para el header y el sustento).
      this.cargarMetricas();
      // Validación Real vs Predicho también se carga sola (sustento, solo lectura).
      setTimeout(() => this.cargarPrediccionesHistoricas(), 400);

      if (this.isSuperAdmin) {
        // Super Administrador: tablero interactivo (selectores). Predicción del próximo feriado.
        setTimeout(() => this.predecirFeriado(), 150);
      } else {
        // Administrador / Investigador: vista de solo lectura con TODOS los feriados a la vez.
        setTimeout(() => this.cargarResumenFeriados(), 150);
      }
    }
  }

  // ==========================================
  // RESUMEN DE FERIADOS (solo lectura, Admin/Investigador)
  // Un mini-gráfico por feriado: ocupación REAL del año en curso (dato medido) vs la ocupación
  // PREDICHA del próximo año (pronóstico del modelo). No hay selectores (no entrenan, solo ven).
  // ==========================================
  async cargarResumenFeriados() {
    const anioReal = new Date().getFullYear();   // año con datos reales recolectados
    const anioPred = anioReal + 1;               // próximo año: todo queda a futuro -> pronóstico
    this.anioReal = anioReal;
    this.anioPred = anioPred;
    this.cargandoResumen = true;
    try {
      // En paralelo: dato REAL por feriado (backend) + predicción diaria del próximo año (modelo).
      const [respReal, respPred]: any[] = await Promise.all([
        this.ocupacionService.getRealPorFeriado(anioReal).toPromise(),
        this.prediccionService.predecirRango(`${anioPred}-01-01`, `${anioPred}-12-31`).toPromise()
      ]);

      // Real: mapa por nombre canónico de la tabla `feriados`.
      const realPorNombre = new Map<string, number | null>();
      for (const f of (respReal?.feriados || [])) realPorNombre.set(f.feriado, f.promedio);

      // Predicho: mapa fecha -> ocupación, para promediar la ventana oficial de cada feriado.
      const porFecha = new Map<string, number>();
      for (const d of (respPred?.predicciones_diarias || [])) porFecha.set(d.fecha, d.ocupacion_predicha);

      const r1 = (n: number) => Math.round(n * 100) / 100;
      // Solo los feriados CON datos históricos: son los únicos con un real medido que comparar.
      this.resumenFeriados = this.FERIADOS_CAT.filter(f => f.conDatos).map(f => {
        // Predicho = promedio de la ventana oficial del feriado en el año pronosticado.
        const v = this.ventanaFeriado(f.id, anioPred);
        const vals: number[] = [];
        if (v) {
          const d = new Date(v.oficialIni);
          while (d <= v.oficialFin) {
            const key = this.fmtFecha(d);
            if (porFecha.has(key)) vals.push(porFecha.get(key)!);
            d.setDate(d.getDate() + 1);
          }
        }
        const pred = vals.length ? r1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
        const realVal = (f.nombreBD && realPorNombre.get(f.nombreBD) != null)
          ? r1(realPorNombre.get(f.nombreBD)!)
          : null;
        const delta = (realVal != null && pred != null) ? r1(pred - realVal) : null;
        return { id: f.id, nombre: f.nombre, real: realVal, pred, delta };
      });

      setTimeout(() => this.crearGraficosResumen(), 150);
    } catch (error) {
      console.error('Error cargando resumen de feriados:', error);
      this.mostrarToast('No se pudo cargar el resumen de predicciones.', 'danger');
    } finally {
      this.cargandoResumen = false;
    }
  }

  // Dibuja un mini-gráfico de barras por feriado: 2 barras (real año actual vs predicho próximo año).
  crearGraficosResumen() {
    for (const f of this.resumenFeriados) {
      const ctx = document.getElementById('chartResumen-' + f.id) as HTMLCanvasElement;
      if (!ctx) continue;
      if (this.chartsResumen[f.id]) this.chartsResumen[f.id].destroy();

      this.chartsResumen[f.id] = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: [`Real ${this.anioReal}`, `Predicho ${this.anioPred}`],
          datasets: [{
            label: 'Ocupación (%)',
            data: [f.real ?? 0, f.pred ?? 0],
            backgroundColor: [C_ACTUAL, C_NAVY],
            borderColor: [C_ACTUAL, C_NAVY],
            borderWidth: 1,
            borderRadius: 6,
            maxBarThickness: 64
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (item: any) => `${item.formattedValue}% de ocupación`
              }
            }
          },
          scales: {
            x: { ticks: { color: EJE_TICK }, grid: { display: false } },
            y: {
              beginAtZero: true,
              max: 100,
              ticks: { color: EJE_TICK, callback: (v: any) => v + '%' },
              grid: { color: EJE_GRID }
            }
          }
        }
      });
    }
  }

  // ==========================================
  // TOAST
  // ==========================================
  async mostrarToast(mensaje: string, color: string = 'primary') {
    const toast = await this.toastController.create({
      message: mensaje,
      duration: 3000,
      color: color,
      position: 'bottom'
    });
    await toast.present();
  }

  // ==========================================
  // HANDLERS DE LOS SELECTORES (auto-predicción, sin botón)
  // ==========================================
  onModoHeroChange() {
    if (this.modoHero === 'feriado') {
      if (!this.resultadoFeriado) this.predecirFeriado();
    } else {
      if (!this.resultadoAnual) this.proyectarAnio();
    }
  }

  onFeriadoChange() {
    this.actualizarFeriadoInfo();
    this.predecirFeriado();
  }

  // ==========================================
  // PREDICCIÓN POR FERIADO
  // ==========================================

  // Domingo de Pascua (algoritmo de Gauss/Computus gregoriano) para calcular los feriados
  // movibles (Carnaval cae 48/47 días antes; Semana Santa en torno a Viernes Santo).
  private pascua(anio: number): Date {
    const a = anio % 19;
    const b = Math.floor(anio / 100);
    const c = anio % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(anio, mes - 1, dia);
  }

  private fmtFecha(d: Date): string {
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  }

  // Devuelve la ventana de fechas a predecir para un feriado y año. Se añade ±1 día de contexto
  // (el "puente") para que la gráfica muestre la tendencia alrededor del feriado.
  private ventanaFeriado(id: string, anio: number): { inicio: string; fin: string; oficialIni: Date; oficialFin: Date } | null {
    const cat = this.FERIADOS_CAT.find(f => f.id === id);
    if (!cat) return null;

    let oficialIni: Date;
    let oficialFin: Date;
    if (cat.tipo === 'pascua') {
      const p = this.pascua(anio);
      oficialIni = new Date(p); oficialIni.setDate(p.getDate() + cat.ini);
      oficialFin = new Date(p); oficialFin.setDate(p.getDate() + cat.fin);
    } else {
      oficialIni = new Date(anio, cat.mes - 1, cat.dia);
      oficialFin = new Date(anio, cat.mes - 1, cat.dia + cat.dur - 1);
    }

    const inicio = new Date(oficialIni); inicio.setDate(oficialIni.getDate() - 1);
    const fin = new Date(oficialFin); fin.setDate(oficialFin.getDate() + 1);
    return { inicio: this.fmtFecha(inicio), fin: this.fmtFecha(fin), oficialIni, oficialFin };
  }

  // Selecciona el feriado CON DATOS cuyo inicio oficial es el más próximo a futuro (incluye hoy).
  // Se ignoran los feriados sin datos históricos (Navidad, Año Nuevo, etc.) para que el tablero
  // no abra mostrando una "proyección sin datos"; esos siguen disponibles en el desplegable.
  private seleccionarProximoFeriado(): void {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const anioActual = hoy.getFullYear();
    let mejor: { id: string; anio: number; t: number } | null = null;
    for (const anio of [anioActual, anioActual + 1]) {
      for (const f of this.FERIADOS_CAT) {
        if (!f.conDatos) continue;  // el valor por defecto siempre es un feriado con respaldo real
        const v = this.ventanaFeriado(f.id, anio);
        if (!v) continue;
        const t = v.oficialIni.getTime();
        if (t >= hoy.getTime() && (!mejor || t < mejor.t)) {
          mejor = { id: f.id, anio, t };
        }
      }
    }
    if (mejor) {
      this.feriadoSel = mejor.id;
      this.anioSel = mejor.anio;
    }
  }

  // Recalcula el texto informativo del feriado seleccionado (nombre, rango de fechas y si tiene
  // datos). Se llama al iniciar y al cambiar el feriado o el año (ionChange).
  actualizarFeriadoInfo(): void {
    const cat = this.FERIADOS_CAT.find(f => f.id === this.feriadoSel);
    const v = this.ventanaFeriado(this.feriadoSel, this.anioSel);
    if (!cat || !v) {
      this.feriadoInfo = null;
      return;
    }

    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const txt = (d: Date) => `${d.getDate()} ${meses[d.getMonth()]}`;
    const rangoTexto = v.oficialIni.getTime() === v.oficialFin.getTime()
      ? txt(v.oficialIni)
      : `${txt(v.oficialIni)} al ${txt(v.oficialFin)}`;
    this.feriadoInfo = { nombre: cat.nombre, conDatos: cat.conDatos, rangoTexto };
  }

  async predecirFeriado() {
    const cat = this.FERIADOS_CAT.find(f => f.id === this.feriadoSel);
    const v = this.ventanaFeriado(this.feriadoSel, this.anioSel);
    if (!cat || !v) {
      this.mostrarToast('Seleccione un feriado válido.', 'warning');
      return;
    }

    this.prediciendoFeriado = true;
    try {
      const response: any = await this.prediccionService
        .predecirRango(v.inicio, v.fin)
        .toPromise();

      this.resultadoFeriado = response;
      this.resultadoFeriadoNombre = cat.nombre;
      this.resultadoFeriadoAnio = this.anioSel;

      const dias: any[] = response?.predicciones_diarias || [];
      const valores = dias.map((d: any) => d.ocupacion_predicha);
      this.feriadoMin = valores.length ? Math.round(Math.min(...valores)) : 0;
      this.feriadoMax = valores.length ? Math.round(Math.max(...valores)) : 0;

      setTimeout(() => this.crearGraficoFeriado(), 100);
    } catch (error) {
      console.error('Error prediciendo feriado:', error);
      this.mostrarToast('Error al generar la predicción. Verifique que exista un modelo entrenado.', 'danger');
    } finally {
      this.prediciendoFeriado = false;
    }
  }

  crearGraficoFeriado() {
    const ctx = document.getElementById('chartFeriado') as HTMLCanvasElement;
    if (!ctx || !this.resultadoFeriado) return;

    if (this.chartFeriado) this.chartFeriado.destroy();

    const dias: any[] = this.resultadoFeriado.predicciones_diarias || [];
    const etiqueta = (d: any) => {
      const f = d.fecha ? `${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)}` : '';
      return `${d.dia_semana || ''} ${f}`.trim();
    };

    this.chartFeriado = new Chart(ctx, {
      type: 'line',
      data: {
        labels: dias.map(etiqueta),
        datasets: [{
          label: 'Ocupación esperada (%)',
          data: dias.map((d: any) => d.ocupacion_predicha),
          // Estilo "electrocardiograma": línea de tendencia continua con área suave
          // bajo la curva, para leer cómo sube/baja la ocupación a lo largo del feriado.
          borderColor: C_NAVY,
          backgroundColor: C_NAVY_FILL,
          borderWidth: 3,
          tension: 0.35,
          fill: true,
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: C_NAVY,
          pointBorderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          title: {
            display: true,
            text: `Ocupación esperada — ${this.resultadoFeriadoNombre} ${this.resultadoFeriadoAnio}`,
            color: TITULO_CHART,
            font: { size: 14, weight: 'bold' }
          }
        },
        scales: {
          x: { ticks: { color: EJE_TICK }, grid: { color: EJE_GRID } },
          y: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: 'Ocupación (%)', color: EJE_TICK },
            ticks: { color: EJE_TICK }, grid: { color: EJE_GRID }
          }
        }
      }
    });
  }

  // ==========================================
  // PROYECCIÓN ANUAL (banda de confianza)
  // ==========================================

  // RMSE del modelo en uso (su error típico), para dibujar la banda de confianza.
  private rmseModeloActual(): number {
    const c = this.comparacion;
    if (!c) return 5;
    const nombre = (this.modeloUsado || '').toLowerCase();
    let m: any = null;
    if (nombre.includes('forest')) m = c.random_forest;
    else if (nombre.includes('xgb')) m = c.xgboost;
    else if (nombre.includes('ridge')) m = c.ridge;
    if (!m) m = c.random_forest || c.xgboost || c.ridge;
    const r = m?.rmse;
    return (typeof r === 'number' && r > 0) ? r : 5;
  }

  async proyectarAnio() {
    const anio = this.anioProyeccion;
    const inicio = `${anio}-01-01`;
    const fin = `${anio}-12-31`;

    this.proyectandoAnio = true;
    try {
      const response: any = await this.prediccionService.predecirRango(inicio, fin).toPromise();
      const dias: any[] = response?.predicciones_diarias || [];

      // Agrupar las predicciones diarias por mes y promediar.
      const acumulado: { [mes: number]: number[] } = {};
      for (const d of dias) {
        const mes = parseInt(String(d.fecha || '0000-00').slice(5, 7), 10);
        if (!mes) continue;
        (acumulado[mes] = acumulado[mes] || []).push(d.ocupacion_predicha);
      }

      const nombresMes = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const rmse = Math.round(this.rmseModeloActual() * 100) / 100;
      const r1 = (n: number) => Math.round(n * 100) / 100;

      const meses: any[] = [];
      for (let i = 1; i <= 12; i++) {
        const vals = acumulado[i] || [];
        const prom = vals.length ? r1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
        meses.push({
          mes: i,
          nombre: nombresMes[i - 1],
          valor: prom,
          tiene: vals.length > 0,
          inf: Math.max(0, r1(prom - rmse)),
          sup: Math.min(100, r1(prom + rmse))
        });
      }

      const conValor = meses.filter(m => m.tiene);
      const valores = conValor.map(m => m.valor);
      const promedio = valores.length ? r1(valores.reduce((a, b) => a + b, 0) / valores.length) : 0;
      const pico = conValor.length ? conValor.reduce((a, b) => (b.valor > a.valor ? b : a)) : null;
      const valle = conValor.length ? conValor.reduce((a, b) => (b.valor < a.valor ? b : a)) : null;

      this.resultadoAnual = {
        anio,
        meses,
        promedio,
        pico,
        valle,
        rmse,
        modelo: response?.modelo_usado || this.modeloUsado
      };

      setTimeout(() => this.crearGraficoAnual(), 120);
    } catch (error) {
      console.error('Error en proyección anual:', error);
      this.mostrarToast('Error al generar la proyección anual. Verifique que exista un modelo entrenado.', 'danger');
    } finally {
      this.proyectandoAnio = false;
    }
  }

  // Gráfico tipo pronóstico: línea de ocupación proyectada + banda de confianza sombreada.
  crearGraficoAnual() {
    const ctx = document.getElementById('chartAnual') as HTMLCanvasElement;
    if (!ctx || !this.resultadoAnual) return;

    if (this.chartAnual) this.chartAnual.destroy();

    const meses: any[] = this.resultadoAnual.meses;
    const labels = meses.map(m => m.nombre);
    const valores = meses.map(m => m.valor);
    const inf = meses.map(m => m.inf);
    const sup = meses.map(m => m.sup);

    this.chartAnual = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            // Límite inferior (invisible, sirve de base para la banda)
            label: 'Límite inferior',
            data: inf,
            borderColor: 'rgba(11, 79, 108, 0)',
            backgroundColor: 'rgba(11, 79, 108, 0.10)',
            pointRadius: 0,
            fill: false,
            tension: 0.35
          },
          {
            // Límite superior: rellena hacia el dataset anterior (la banda)
            label: 'Banda de confianza (± error)',
            data: sup,
            borderColor: 'rgba(11, 79, 108, 0)',
            backgroundColor: 'rgba(11, 79, 108, 0.14)',
            pointRadius: 0,
            fill: '-1',
            tension: 0.35
          },
          {
            // Estilo "electrocardiograma" unificado (la banda de confianza va aparte).
            label: 'Ocupación proyectada (%)',
            data: valores,
            borderColor: C_NAVY,
            backgroundColor: C_NAVY_FILL,
            borderWidth: 3,
            tension: 0.35,
            fill: false,
            pointRadius: 5,
            pointHoverRadius: 7,
            pointBackgroundColor: '#ffffff',
            pointBorderColor: C_NAVY,
            pointBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: LEYENDA,
              filter: (item: any) => item.text !== 'Límite inferior'
            }
          },
          title: {
            display: true,
            text: `Proyección de ocupación ${this.resultadoAnual.anio} — ${this.resultadoAnual.modelo || 'Modelo ML'}`,
            color: TITULO_CHART,
            font: { size: 14, weight: 'bold' }
          }
        },
        scales: {
          x: { ticks: { color: EJE_TICK }, grid: { color: EJE_GRID } },
          y: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: 'Ocupación (%)', color: EJE_TICK },
            ticks: { color: EJE_TICK }, grid: { color: EJE_GRID }
          }
        }
      }
    });
  }

  // ==========================================
  // MÉTRICAS Y MODELOS
  // ==========================================
  async cargarMetricas() {
    try {
      const response: any = await this.etlService.getMetricas().toPromise();
      this.metricas = response;

      // /metricas del microservicio trae: entrenado, estado_modelo, modelo_usado y métricas por
      // algoritmo. NO trae 'comparacion' (eso solo viene en POST /entrenar); la armamos aquí.
      if (response?.entrenado) {
        this.modeloListo = true;
        this.modeloUsado = response.modelo_usado || 'Modelo ML';
        this.comparacion = this.armarComparacion(response.metricas, response.modelo_usado);
        this.precisionModelo = this.precisionDelGanador();
        if (this.comparacion) {
          setTimeout(() => this.crearGraficoComparacion(), 100);
        }
      }
    } catch (error) {
      console.error('Error cargando métricas:', error);
    }
  }

  // Arma 'comparacion' con el mismo formato que devuelve POST /entrenar a partir de las métricas
  // por algoritmo de /metricas. Devuelve null si no hay métricas.
  private armarComparacion(metricas: any, ganador: string): any {
    const rf = metricas?.['Random Forest'];
    if (!rf) return null;
    const xgboost = metricas['XGBoost'] || {};
    const ridge = metricas['Ridge'] || null;
    const baseline = metricas['Baseline'] || null;
    // El baseline NO entra en la diferencia de precisión: es solo la referencia a vencer.
    const precisiones = [rf, xgboost, ridge].filter(m => m).map(m => m.precision || 0);
    return {
      ganador,
      random_forest: rf,
      xgboost,
      ridge,
      baseline,
      diferencia_precision: Math.round((Math.max(...precisiones) - Math.min(...precisiones)) * 100) / 100
    };
  }

  // ¿El modelo en uso coincide con el de esta tarjeta? ('forest' | 'xgb' | 'ridge')
  esGanador(clave: string): boolean {
    return (this.modeloUsado || '').toLowerCase().includes(clave);
  }

  // Precisión del modelo en uso (para el badge del encabezado).
  private precisionDelGanador(): number {
    const c = this.comparacion;
    if (!c) return 0;
    if (this.esGanador('forest') && c.random_forest) return c.random_forest.precision || 0;
    if (this.esGanador('xgb') && c.xgboost) return c.xgboost.precision || 0;
    if (this.esGanador('ridge') && c.ridge) return c.ridge.precision || 0;
    const m = c.random_forest || c.xgboost || c.ridge;
    return m?.precision || 0;
  }

  async entrenarModelo() {
    this.entrenando = true;
    try {
      const response: any = await this.prediccionService.entrenarModelo().toPromise();

      this.metricas = response.metricas;
      this.comparacion = response.comparacion;
      this.modeloListo = true;
      this.modeloUsado = response.mejor_modelo || 'Modelo entrenado';
      this.precisionModelo = this.precisionDelGanador();

      setTimeout(() => this.crearGraficoComparacion(), 100);

      this.mostrarToast('Entrenamiento completado correctamente', 'success');
    } catch (error) {
      console.error('Error entrenando:', error);
      this.mostrarToast('Error al entrenar los modelos de predicción', 'danger');
    } finally {
      this.entrenando = false;
    }
  }

  // ==========================================
  // GRÁFICO COMPARACIÓN
  // ==========================================
  crearGraficoComparacion() {
    const ctx = document.getElementById('chartComparacion') as HTMLCanvasElement;
    if (!ctx || !this.comparacion) return;

    if (this.chartComparacion) this.chartComparacion.destroy();

    const rf = this.comparacion.random_forest;
    const xgb = this.comparacion.xgboost;
    const ridge = this.comparacion.ridge;
    const baseline = this.comparacion.baseline;

    const datasets: any[] = [
      {
        label: 'Random Forest',
        data: [rf.precision, rf.r2 * 100, rf.mae],
        backgroundColor: 'rgba(11, 79, 108, 0.85)',
        borderColor: C_NAVY,
        borderWidth: 2
      },
      {
        label: 'XGBoost',
        data: [xgb.precision, xgb.r2 * 100, xgb.mae],
        backgroundColor: 'rgba(217, 119, 6, 0.8)',
        borderColor: C_XGB,
        borderWidth: 2
      }
    ];
    if (ridge) {
      datasets.push({
        label: 'Ridge (Lineal)',
        data: [ridge.precision, ridge.r2 * 100, ridge.mae],
        backgroundColor: 'rgba(15, 118, 110, 0.8)',
        borderColor: C_TEAL,
        borderWidth: 2
      });
    }
    if (baseline) {
      datasets.push({
        label: 'Baseline (promedio)',
        data: [baseline.precision, baseline.r2 * 100, baseline.mae],
        backgroundColor: 'rgba(148, 163, 184, 0.7)',
        borderColor: C_BASELINE,
        borderWidth: 2
      });
    }

    this.chartComparacion = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Precisión (%)', 'R² Score', 'MAE'],
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: LEYENDA } },
          title: {
            display: true,
            text: 'Comparación de modelos (Baseline = referencia)',
            color: TITULO_CHART,
            font: { size: 14, weight: 'bold' }
          }
        },
        scales: {
          x: { ticks: { color: EJE_TICK }, grid: { color: EJE_GRID } },
          y: { beginAtZero: true, ticks: { color: EJE_TICK }, grid: { color: EJE_GRID } }
        }
      }
    });
  }

  // ==========================================
  // VALIDACIÓN REAL VS PREDICHO (carga sola)
  // ==========================================
  async cargarPrediccionesHistoricas() {
    this.cargandoHistoricas = true;
    try {
      const response: any = await this.etlService.getHistoricalPredictions().toPromise();

      this.prediccionesHistoricas = response.predicciones || [];
      this.precisionPromedio = response.precision_promedio || 0;
      this.errorPromedio = response.error_promedio || 0;
      this.totalRegistrosAnalizados = response.total_registros || 0;

      setTimeout(() => this.crearGraficoHistoricas(), 100);
    } catch (error) {
      console.error('Error cargando predicciones históricas:', error);
    } finally {
      this.cargandoHistoricas = false;
    }
  }

  // ==========================================
  // GRÁFICO HISTÓRICAS (Real vs Predicho)
  // ==========================================
  crearGraficoHistoricas() {
    const ctx = document.getElementById('chartHistoricas') as HTMLCanvasElement;
    if (!ctx || this.prediccionesHistoricas.length === 0) return;

    if (this.chartHistoricas) this.chartHistoricas.destroy();

    const sorted = [...this.prediccionesHistoricas].sort((a, b) =>
      new Date(a.fecha).getTime() - new Date(b.fecha).getTime()
    );

    this.chartHistoricas = new Chart(ctx, {
      type: 'line',
      data: {
        labels: sorted.map((p: any) => p.fecha),
        datasets: [
          {
            // Estilo en capas (tipo PMC, un solo eje): PREDICHO = área de tendencia
            // ("montaña" de fondo); REAL = puntos dispersos observados encima.
            label: 'Predicho (tendencia)',
            data: sorted.map((p: any) => p.valor_predicho),
            borderColor: C_NAVY,
            backgroundColor: 'rgba(11, 79, 108, 0.15)',
            borderWidth: 3,
            tension: 0.35,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 0,
            order: 2
          },
          {
            label: 'Real (observado)',
            data: sorted.map((p: any) => p.valor_real),
            borderColor: 'rgba(220, 38, 38, 0)',
            showLine: false,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: C_ACTUAL,
            pointBorderColor: '#ffffff',
            pointBorderWidth: 1,
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: LEYENDA } },
          title: {
            display: true,
            text: `Real vs Predicho (Precisión: ${this.precisionPromedio}%)`,
            color: TITULO_CHART,
            font: { size: 13, weight: 'bold' }
          }
        },
        scales: {
          x: { ticks: { color: EJE_TICK }, grid: { color: EJE_GRID } },
          y: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: 'Ocupación (%)', color: EJE_TICK },
            ticks: { color: EJE_TICK }, grid: { color: EJE_GRID }
          }
        }
      }
    });
  }
}
