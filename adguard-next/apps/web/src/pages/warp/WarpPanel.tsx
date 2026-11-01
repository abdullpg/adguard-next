import { createSignal } from 'solid-js';
import { Show } from 'solid-js';
import { Banner, Button, Card, ListItem, Skeleton, StaleNote, StatusPill, Switch, TextField } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

/** Status dan kontrol WARP. Dipakai di halaman WARP dan di Settings supaya hanya ada satu implementasi. */
export const WarpPanel = () => {
  // Status WARP diambil ulang tiap 5 detik. Tombol mengubah keadaan, lalu status diambil lagi.
  const [warp, { refetch: refetchWarp, mutate: setWarp, staleSince }] = createPolledResource(() => api.warpStatus(), 5000);
  const [warpBusy, setWarpBusy] = createSignal(false);
  const [warpNote, setWarpNote] = createSignal('');

  const pauseWarp = async (minutes: number) => {
    setWarpBusy(true);
    setWarpNote('');
    try {
      setWarp(await api.warpPause(minutes));
    } catch {
      setWarpNote('Could not pause WARP.');
    } finally {
      setWarpBusy(false);
      void refetchWarp();
    }
  };

  const pausedUntilText = (ms: number) =>
    new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const setAutoWarp = async (on: boolean) => {
    setWarpBusy(true);
    setWarpNote('');
    try {
      setWarp(await api.warpAutoConnect(on));
    } catch {
      setWarpNote('Could not save the auto-connect setting.');
    } finally {
      setWarpBusy(false);
      void refetchWarp();
    }
  };

  const [endpoint, setEndpoint] = createSignal('');

  const rotateWarp = async () => {
    setWarpBusy(true);
    setWarpNote('');
    try {
      setWarp(await api.warpRotate(endpoint().trim()));
    } catch {
      setWarpNote('Could not change the server. The endpoint must look like 162.159.198.2:443.');
    } finally {
      setWarpBusy(false);
      void refetchWarp();
    }
  };

  const toggleWarp = async (on: boolean) => {
    setWarpBusy(true);
    setWarpNote('');
    try {
      const next = on ? await api.warpConnect() : await api.warpDisconnect();
      setWarp(next);
    } catch {
      setWarpNote(on ? 'Could not connect WARP. Check that it is installed and registered.' : 'Could not disconnect WARP.');
    } finally {
      setWarpBusy(false);
      void refetchWarp();
    }
  };


  return (
    <>
      <StaleNote since={staleSince()} />
          <Card title="WARP">
            <Show when={warp()} fallback={<Skeleton label="WARP status" lines={3} />}>
              {(w) => (
                <>
                  <ListItem
                    headline="Connection"
                    supporting={
                      w().installed ? `Version ${w().version || 'unknown'}` : 'WARP is not installed on this device.'
                    }
                    trailing={
                      <StatusPill
                        tone={w().connected ? 'on' : 'off'}
                        label={!w().installed ? 'Not installed' : w().connected ? 'Connected' : 'Disconnected'}
                      />
                    }
                  />
                  <ListItem
                    headline="Server"
                    supporting={w().connected ? 'Cloudflare edge address the tunnel is connected to.' : 'Not connected.'}
                    trailing={<span>{w().endpoint || '—'}</span>}
                  />
                  <ListItem
                    headline="Exit IP"
                    supporting="The address websites see while WARP is on."
                    trailing={<span>{w().exit_ip || '—'}</span>}
                  />
                  <ListItem
                    headline="Change server"
                    supporting="Reconnects to get a new address. Fill IP:PORT to force a server; leave empty to use Cloudflare's choice."
                    trailing={
                      <div style={{ display: 'flex', gap: '8px', 'align-items': 'center' }}>
                        <TextField
                          label="Endpoint"
                          placeholder="162.159.198.2:443"
                          value={endpoint()}
                          onInput={(e) => setEndpoint(e.currentTarget.value)}
                        />
                        <Button variant="outlined" loading={warpBusy()} disabled={!w().installed || warpBusy()} onClick={rotateWarp}>
                          Change
                        </Button>
                      </div>
                    }
                  />
                  <ListItem
                    headline="Pause"
                    supporting={
                      w().paused_until
                        ? `Paused until ${pausedUntilText(w().paused_until)}. WARP reconnects automatically.`
                        : 'Turn WARP off for a while, then it reconnects by itself.'
                    }
                    trailing={
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <Button
                          variant="outlined"
                          disabled={!w().installed || warpBusy() || !!w().paused_until}
                          onClick={() => pauseWarp(30)}
                        >
                          30 min
                        </Button>
                        <Button variant="outlined" disabled={!w().installed || warpBusy()} onClick={() => pauseWarp(60)}>
                          1 hour
                        </Button>
                      </div>
                    }
                  />
                  <ListItem
                    headline="Connect automatically"
                    supporting="Connects WARP when Sluice starts and again if it drops. Turning WARP off by hand keeps it off until the next start."
                    trailing={
                      <Switch
                        label="Connect WARP automatically"
                        checked={w().auto_connect}
                        disabled={!w().installed || warpBusy()}
                        onChange={setAutoWarp}
                      />
                    }
                  />
                  <ListItem
                    headline="Tunnel"
                    supporting="Sends outgoing traffic through Cloudflare WARP. DNS still goes through Sluice."
                    trailing={
                      <Button
                        variant={w().connected ? 'outlined' : 'filled'}
                        loading={warpBusy()}
                        disabled={!w().installed || warpBusy()}
                        onClick={() => toggleWarp(!w().connected)}
                      >
                        {w().connected ? 'Disconnect' : 'Connect'}
                      </Button>
                    }
                  />
                </>
              )}
            </Show>
            <Show when={warpNote()}>
              <Banner message={warpNote()} />
            </Show>
          </Card>

    </>
  );
};
