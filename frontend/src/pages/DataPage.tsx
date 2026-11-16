import {
  Alert,
  Anchor,
  Button,
  Card,
  Checkbox,
  Grid,
  Group,
  Loader,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import type { ProcessedSpectrum, SweepDetail, SweepInfo } from "../api/client";
import {
  type CurveSpec,
  exportUrl,
  useFrameSweeps,
  useMergedCurve,
  useProcessed,
  useSweepCurves,
  useSweepDetails,
} from "../api/data";
import { useFrame } from "../api/frames";
import { useMeasurementOptions } from "../api/measurements";
import { PageLoader } from "../auth/guards";
import { Chart, type Trace } from "../data/Chart";
import {
  axisLabels,
  baseSpectra,
  DEAD_TIME_SUFFIX,
  defaultSpectrum,
  PROCESSED_VIEWS,
  SPECTRUM_LABELS,
  VIEW_LABELS,
  type ViewKind,
} from "../data/labels";
import { describeMeasurement } from "../frames/measurementText";
import { FrameStateBadge } from "../frames/FrameStateBadge";

/** Plot a frame's measured data and download it (requirements §11.4, §11.5). */
export function DataPage() {
  const { barcode = "" } = useParams();
  // ?sample=<id> (from the Samples page) opens on that sample's position.
  const [search] = useSearchParams();
  const { data: frame, error: frameError } = useFrame(barcode);
  const { data: sweeps, isPending, error } = useFrameSweeps(barcode);

  if (frameError || error) return <Alert color="red">{(frameError ?? error)!.message}</Alert>;
  if (!frame || isPending) return <PageLoader />;

  return (
    <Stack>
      <Anchor component={Link} to={`/frames/${frame.barcode}`} size="sm">
        ← Frame {frame.barcode}
      </Anchor>
      <Group justify="space-between">
        <Group>
          <Title order={2}>
            Data · <span style={{ fontFamily: "var(--mantine-font-family-monospace)" }}>{frame.barcode}</span>
          </Title>
          <FrameStateBadge state={frame.state} />
        </Group>
        {sweeps.length > 0 && (
          <Button
            component="a"
            href={exportUrl(frame.barcode)}
            download
            variant="light"
            leftSection={<IconDownload size={16} />}
          >
            Download all (ZIP)
          </Button>
        )}
      </Group>
      {sweeps.length === 0 ? (
        <Text c="dimmed">
          No data yet. Measured sweeps appear here as soon as the beamline uploads them.
        </Text>
      ) : (
        <Viewer
          sweeps={sweeps}
          initialPosition={
            frame.positions.find((p) => p.sample_id === search.get("sample"))?.position
          }
          sampleNames={Object.fromEntries(frame.positions.map((p) => [p.position, p.sample_name]))}
        />
      )}
    </Stack>
  );
}

// Fixed colours, so the fitted functions are recognisable in every plot.
const COLORS = {
  data: "#1c7ed6",
  preEdge: "#f08c00",
  postEdge: "#2f9e44",
  background: "#e03131",
  real: "#f08c00",
  imaginary: "#2f9e44",
  window: "#868e96",
};

function Viewer({
  sweeps,
  sampleNames,
  initialPosition,
}: {
  sweeps: SweepInfo[];
  sampleNames: Record<string, string>;
  initialPosition?: string;
}) {
  const { data: options } = useMeasurementOptions();

  // One row per measurement and batch, in the order of the sweeps (position, number, batch).
  const rows = useMemo(() => {
    const byKey = new Map<string, SweepInfo[]>();
    for (const s of sweeps) {
      const key = rowKey(s);
      byKey.set(key, [...(byKey.get(key) ?? []), s]);
    }
    return byKey;
  }, [sweeps]);

  // Opens on the last batch of the position's first measurement, or of the first measurement.
  const [rowChoice, setRow] = useState<string | null>(() => {
    const start = sweeps.find((s) => s.position === initialPosition) ?? sweeps[0]!;
    return rowKey(sweeps.filter((s) => s.measurement_id === start.measurement_id).at(-1)!);
  });
  const selected = rowChoice && rows.has(rowChoice) ? rowChoice : rows.keys().next().value!;
  // Never empty: every row has sweeps.
  const inBatch = useMemo(() => rows.get(selected)!, [rows, selected]);
  const first = inBatch[0]!;

  const [viewChoice, setView] = useState<ViewKind>("spectrum");
  const [spectrumChoice, setSpectrum] = useState<string | null>(null);
  const [deadTime, setDeadTime] = useState(true);
  const [channelChoice, setChannel] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // Two merges: of all sweeps in the batch (whatever is checked) and of the checked ones.
  const [mergeAll, setMergeAll] = useState(false);
  const [mergeChecked, setMergeChecked] = useState(false);
  const [parts, setParts] = useState({ real: false, imaginary: false });

  const channels = first.channels.filter((c) => c !== "energy");
  // Without a derived spectrum only raw signals and metadata can be shown (nothing processed).
  const view: ViewKind =
    first.spectra.length || viewChoice === "metadata" ? viewChoice : "raw";
  const processedView = PROCESSED_VIEWS.includes(view);
  const metadataView = view === "metadata";
  const spectrumView = !metadataView && view !== "raw";
  const spectrumOptions = baseSpectra(first);
  const baseSpectrum =
    spectrumChoice && spectrumOptions.includes(spectrumChoice)
      ? spectrumChoice
      : defaultSpectrum(first);
  // The dead-time corrected variant, if every sweep of the batch has the factors (DTF_n) for it.
  const corrected = baseSpectrum ? baseSpectrum + DEAD_TIME_SUFFIX : undefined;
  const canCorrect = !!corrected && inBatch.every((s) => s.spectra.includes(corrected));
  const spectrum = canCorrect && deadTime ? corrected : baseSpectrum;
  const channel = channelChoice && channels.includes(channelChoice) ? channelChoice : channels[0];
  const name = view === "raw" ? channel : spectrum;
  const spec: CurveSpec | null =
    processedView || metadataView || !name
      ? null
      : { view: view === "raw" ? "raw" : "spectrum", name };

  const shown = useMemo(() => inBatch.filter((s) => !hidden.has(s.id)), [inBatch, hidden]);
  const details = useSweepDetails(shown, metadataView);
  const curves = useSweepCurves(shown, spec);
  const mergedAll = useMergedCurve(inBatch, spec, mergeAll);
  const mergedChecked = useMergedCurve(shown, spec, mergeChecked);
  // Processing input: the checked sweep, or the merge of the checked sweeps.
  const processed = useProcessed(processedView ? shown : [], spectrum);

  const traces = useMemo(() => {
    if (processedView) return processedTraces(view, processed.data, parts);
    const result: Trace[] = shown.flatMap((s, i) => {
      const data = curves.data[i];
      return data ? [{ name: `Sweep ${s.sweep_no}`, x: data.x, y: data.y }] : [];
    });
    if (mergeAll && mergedAll.data && inBatch.length > 1) {
      result.push({ name: `Merged, all (${inBatch.length})`, ...mergedAll.data, emphasis: true });
    }
    if (mergeChecked && mergedChecked.data && shown.length > 1) {
      result.push({
        name: `Merged, checked (${shown.length})`,
        ...mergedChecked.data,
        emphasis: true,
        dashed: true,
      });
    }
    return result;
  }, [
    view,
    processedView,
    processed.data,
    parts,
    shown,
    inBatch,
    curves.data,
    mergeAll,
    mergedAll.data,
    mergeChecked,
    mergedChecked.data,
  ]);
  const loading = metadataView
    ? details.isLoading
    : processedView
      ? processed.isLoading
      : curves.isLoading ||
        (mergeAll && mergedAll.isLoading) ||
        (mergeChecked && mergedChecked.isLoading);
  const failed = metadataView
    ? details.error
    : processedView
      ? processed.error
      : (curves.error ?? mergedAll.error ?? mergedChecked.error);
  const [xLabel, yLabel] = axisLabels(view, name);
  // "Merge all sweeps" does not depend on which sweeps are checked.
  const nothingToPlot =
    shown.length === 0 && (processedView || metadataView || !(mergeAll && inBatch.length > 1));

  const toggle = (id: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Stack>
      <Group align="end" wrap="wrap">
        <SegmentedControl
          value={view}
          onChange={(value) => setView(value as ViewKind)}
          data={(["spectrum", "raw", "mu", "chi", "chir", "metadata"] as const).map((v) => ({
            value: v,
            label: VIEW_LABELS[v],
            disabled: v !== "raw" && v !== "metadata" && first.spectra.length === 0,
          }))}
        />
        {spectrumView && first.spectra.length > 0 && (
          <Select
            aria-label="Spectrum"
            data={spectrumOptions.map((s) => ({ value: s, label: SPECTRUM_LABELS[s] ?? s }))}
            value={baseSpectrum ?? null}
            onChange={setSpectrum}
            allowDeselect={false}
            w={300}
          />
        )}
        {spectrumView && canCorrect && (
          <Switch
            label="Dead-time correction"
            checked={deadTime}
            onChange={(e) => setDeadTime(e.currentTarget.checked)}
            mb={8}
          />
        )}
        {view === "raw" && (
          <Select
            aria-label="Channel"
            data={channels}
            value={channel ?? null}
            onChange={setChannel}
            allowDeselect={false}
            searchable
            w={200}
          />
        )}
        {view === "chir" && (
          <Group gap="md">
            <Checkbox
              label="Real part"
              checked={parts.real}
              onChange={(e) => setParts({ ...parts, real: e.currentTarget.checked })}
            />
            <Checkbox
              label="Imaginary part"
              checked={parts.imaginary}
              onChange={(e) => setParts({ ...parts, imaginary: e.currentTarget.checked })}
            />
          </Group>
        )}
      </Group>
      <Grid gap="md">
        <Grid.Col span={{ base: 12, md: 3 }}>
          <Card withBorder>
            <Stack gap="xs">
              <Group justify="space-between">
                <Text fw={600} size="sm">
                  Sweeps
                </Text>
                <Group gap={4}>
                  <Button size="compact-xs" variant="subtle" onClick={() => setHidden(new Set())}>
                    All
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => setHidden(new Set(inBatch.map((s) => s.id)))}
                  >
                    None
                  </Button>
                </Group>
              </Group>
              {inBatch.map((s) => (
                <Checkbox
                  key={s.id}
                  label={`Sweep ${s.sweep_no}`}
                  checked={!hidden.has(s.id)}
                  onChange={() => toggle(s.id)}
                />
              ))}
              {processedView ? (
                <Text size="xs" c="dimmed" mt="xs">
                  {shown.length > 1
                    ? `Processing the merge of sweeps ${shown.map((s) => s.sweep_no).join(", ")}.`
                    : shown.length === 1
                      ? `Processing sweep ${shown[0]!.sweep_no}.`
                      : "Check the sweeps to process; several are merged first."}
                </Text>
              ) : metadataView ? (
                <Text size="xs" c="dimmed" mt="xs">
                  One column per checked sweep.
                </Text>
              ) : (
                <>
                  <Switch
                    mt="xs"
                    label="Merge all sweeps"
                    checked={mergeAll}
                    onChange={(e) => setMergeAll(e.currentTarget.checked)}
                    disabled={inBatch.length < 2}
                  />
                  <Switch
                    label="Merge checked sweeps"
                    checked={mergeChecked}
                    onChange={(e) => setMergeChecked(e.currentTarget.checked)}
                    disabled={shown.length < 2}
                  />
                </>
              )}
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 9 }}>
          <Card withBorder pos="relative">
            {failed && <Alert color="red">{failed.message}</Alert>}
            {processedView && processed.data && processed.data.problems.length > 0 && (
              <Alert color="yellow" title="Processing incomplete" mb="sm">
                {processed.data.problems.join(" ")}
              </Alert>
            )}
            {loading && (
              <Group gap="xs" pos="absolute" top={8} right={12} style={{ zIndex: 1 }}>
                <Loader size="xs" />
                <Text size="xs" c="dimmed">
                  Loading…
                </Text>
              </Group>
            )}
            {nothingToPlot ? (
              <Text c="dimmed" ta="center" py="xl">
                {processedView || metadataView
                  ? "Select at least one sweep."
                  : "Select at least one sweep, or merge all sweeps."}
              </Text>
            ) : metadataView ? (
              <MetadataTable sweeps={shown} details={details.data} />
            ) : (
              <Chart
                traces={traces}
                xLabel={xLabel}
                yLabel={yLabel}
                title={`${describeMeasurement(first.measured, options)} — ${sampleNames[first.position] ?? "sample"}`}
                height={PLOT_HEIGHT}
              />
            )}
          </Card>
        </Grid.Col>
      </Grid>
      <MeasurementTable
        rows={rows}
        selected={selected}
        onSelect={setRow}
        describe={(s) => describeMeasurement(s.measured, options)}
        sampleNames={sampleNames}
      />
      {processedView && processed.data && <ProcessingCard result={processed.data} />}
    </Stack>
  );
}

const rowKey = (s: SweepInfo) => `${s.measurement_id}:${s.batch_no}`;

// Same height as the chart, so switching views does not move the page.
const PLOT_HEIGHT = 460;

/** Metadata of the checked sweeps side by side: what was measured, then as uploaded. */
function MetadataTable({
  sweeps,
  details,
}: {
  sweeps: SweepInfo[];
  details: (SweepDetail | undefined)[];
}) {
  const columns = details.map(
    (d): Record<string, unknown> =>
      d ? { ...d.sweep.measured, points: d.sweep.points, ...d.metadata } : {},
  );
  // Every key of any sweep, in the order they first appear.
  const keys = [...new Set(columns.flatMap((c) => Object.keys(c)))];
  const show = (value: unknown) =>
    value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);

  return (
    <ScrollArea h={PLOT_HEIGHT}>
      <Table striped stickyHeader withColumnBorders fz="sm" verticalSpacing={2}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {sweeps.map((s) => (
              <Table.Th key={s.id}>Sweep {s.sweep_no}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {keys.map((key) => (
            <Table.Tr key={key}>
              <Table.Td c="dimmed">{key}</Table.Td>
              {columns.map((c, i) => (
                <Table.Td key={sweeps[i]!.id} style={{ wordBreak: "break-word" }}>
                  {show(c[key])}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </ScrollArea>
  );
}

/** The control software's yyyy-mm-dd_HH-MM-ss (or _HH_MM_ss) as "yyyy-mm-dd HH:MM:ss"; other
 * values are shown as sent. Local time at the beamline, never converted to another time zone. */
function formatTimeStamp(value: string | null | undefined): string {
  const m = value?.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})[-_:](\d{2})[-_:](\d{2})$/);
  return m ? `${m[1]} ${m[2]}:${m[3]}:${m[4]}` : (value ?? "—");
}

/** The measured data of the frame: one row per measurement and batch; a click selects it. */
function MeasurementTable({
  rows,
  selected,
  onSelect,
  describe,
  sampleNames,
}: {
  rows: Map<string, SweepInfo[]>;
  selected: string;
  onSelect: (key: string) => void;
  describe: (sweep: SweepInfo) => string;
  sampleNames: Record<string, string>;
}) {
  // Rows come grouped by location; every other location gets a subtle background.
  let group = 0;
  let previous: string | undefined;
  return (
    <Card withBorder p={0}>
      <Table highlightOnHover fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Location</Table.Th>
            <Table.Th>Sample</Table.Th>
            <Table.Th>Measurement</Table.Th>
            <Table.Th>Sweeps</Table.Th>
            <Table.Th>Started</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {[...rows].map(([key, list]) => {
            const s = list[0]!;
            // Location and sample only on the first row of each location.
            const firstOfGroup = s.position !== previous;
            if (previous !== undefined && firstOfGroup) group++;
            previous = s.position;
            const background =
              key === selected
                ? "var(--mantine-color-blue-light)"
                : group % 2 === 1
                  ? "light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-5))"
                  : undefined;
            return (
              <Table.Tr
                key={key}
                onClick={() => onSelect(key)}
                aria-selected={key === selected}
                bg={background}
                style={{ cursor: "pointer" }}
              >
                <Table.Td>{firstOfGroup && s.position}</Table.Td>
                <Table.Td>{firstOfGroup && (sampleNames[s.position] ?? "—")}</Table.Td>
                <Table.Td>{describe(s)}</Table.Td>
                <Table.Td>{list.length}</Table.Td>
                <Table.Td>{formatTimeStamp(s.time_stamp_0)}</Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Card>
  );
}

function processedTraces(
  view: ViewKind,
  data: ProcessedSpectrum | undefined,
  parts: { real: boolean; imaginary: boolean },
): Trace[] {
  if (!data) return [];
  if (view === "mu") {
    const result: Trace[] = [{ name: "μ(E)", ...data.mu, color: COLORS.data }];
    // The fitted functions are always drawn (a click on the legend hides one).
    if (data.pre_edge)
      result.push({ name: "Pre-edge", ...data.pre_edge, color: COLORS.preEdge, dashed: true });
    if (data.post_edge)
      result.push({ name: "Post-edge", ...data.post_edge, color: COLORS.postEdge, dashed: true });
    if (data.background)
      result.push({ name: "Background", ...data.background, color: COLORS.background });
    return result;
  }
  if (view === "chi") {
    if (!data.chi) return [];
    const result: Trace[] = [{ name: "k²χ(k)", ...data.chi, color: COLORS.data }];
    if (data.ft_window) {
      // The window (0..1) is scaled to the largest |k²χ(k)| so both are readable together.
      const scale = Math.max(...data.chi.y.map((v) => Math.abs(v ?? 0)), 0) || 1;
      result.push({
        name: "FT window",
        x: data.ft_window.x,
        y: data.ft_window.y.map((v) => (v === null ? null : v * scale)),
        color: COLORS.window,
      });
    }
    return result;
  }
  if (!data.chir) return [];
  const { r, magnitude, real, imaginary } = data.chir;
  const result: Trace[] = [{ name: "|χ(R)|", x: r, y: magnitude, color: COLORS.data }];
  if (parts.real) result.push({ name: "Re χ(R)", x: r, y: real, color: COLORS.real });
  if (parts.imaginary)
    result.push({ name: "Im χ(R)", x: r, y: imaginary, color: COLORS.imaginary });
  return result;
}

/** E0, edge step and the (automatic) parameters of the shown processing. */
function ProcessingCard({ result }: { result: ProcessedSpectrum }) {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={600}>Processing</Text>
        <Grid gap="lg">
          <Grid.Col span={{ base: 12, md: 6 }}>
            <KeyValues
              values={{
                input:
                  result.sweeps.length > 1
                    ? `merge of sweeps ${result.sweeps.join(", ")}`
                    : `sweep ${result.sweeps[0]}`,
                spectrum: SPECTRUM_LABELS[result.spectrum] ?? result.spectrum,
                "E0 (eV)": `${result.e0} (${result.element} ${result.edge}, ${result.e0_source})`,
                "edge step": result.edge_step === null ? "—" : result.edge_step.toPrecision(4),
              }}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <KeyValues values={result.parameters} />
          </Grid.Col>
        </Grid>
      </Stack>
    </Card>
  );
}

function KeyValues({ values }: { values: Record<string, unknown> }) {
  return (
    <Table striped withRowBorders={false} fz="sm" verticalSpacing={2}>
      <Table.Tbody>
        {Object.entries(values).map(([key, value]) => (
          <Table.Tr key={key}>
            <Table.Td c="dimmed" w="45%">
              {key}
            </Table.Td>
            <Table.Td style={{ wordBreak: "break-word" }}>
              {typeof value === "object" ? JSON.stringify(value) : String(value)}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}
