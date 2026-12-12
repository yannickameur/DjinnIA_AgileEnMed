import { test } from "node:test";
import assert from "node:assert/strict";
import {
  discoverNetwork,
  validatedPublicURL,
  defaultRouteInterfaces,
} from "../server/network.js";
const address = (ip) => ({ address: ip, family: "IPv4", internal: false });
test("détection LAN : unique, multiple, Docker, virtuel, absence et port personnalisé", () => {
  const single = discoverNetwork({
    interfaces: { wlan0: [address("192.168.1.50")] },
    port: 4020,
  });
  assert.equal(single.auto, "http://192.168.1.50:4020");
  const multiple = discoverNetwork({
    interfaces: {
      wlan0: [address("192.168.1.50")],
      en0: [address("10.0.0.20")],
    },
  });
  assert.equal(multiple.auto, null);
  assert.equal(multiple.options.length, 2);
  const filtered = discoverNetwork({
    interfaces: {
      lo: [{ ...address("127.0.0.1"), internal: true }],
      docker0: [address("172.17.0.1")],
      "br-abcd": [address("172.18.0.1")],
      br0: [address("172.19.0.1")],
      veth9: [address("172.20.0.1")],
      tun0: [address("10.8.0.1")],
      "vEthernet (Default Switch)": [address("172.21.0.1")],
      wlan0: [
        address("192.168.1.50"),
        address("169.254.1.1"),
        { family: "IPv6", address: "fe80::1" },
      ],
    },
  });
  assert.equal(filtered.options.length, 1);
  assert.equal(filtered.auto, "http://192.168.1.50:3000");
  assert.equal(discoverNetwork({ interfaces: {} }).auto, null);
});
test("URL publique validée prioritaire, pas de localhost, credentials, secret ou Host", () => {
  assert.equal(
    discoverNetwork({
      interfaces: { en0: [address("10.0.0.2")] },
      publicURL: "https://atelier.example/",
    }).auto,
    "https://atelier.example",
  );
  for (const u of [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://[::1]",
    "http://example.com",
    "https://user:secret@example.com",
    "https://example.com/?key=secret",
    "https://example.com/#secret",
    "https://example.com/admin",
    "http://169.254.1.1",
  ])
    assert.equal(validatedPublicURL(u), null, u);
  assert.equal(
    validatedPublicURL("http://192.168.1.50:4020"),
    "http://192.168.1.50:4020",
  );
  assert.equal(
    discoverNetwork({
      interfaces: {},
      publicURL: "https://secret.example",
      blockedValues: ["secret"],
    }).configured,
    null,
  );
  assert.ok(
    discoverNetwork({ interfaces: {}, publicURL: "http://localhost:3000" })
      .warning,
  );
});

test("route par défaut : métrique, interface pertinente et ambiguïté", () => {
  const header =
    "Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\n";
  const routes =
    header +
    "wlan0 00000000 0100000A 0003 0 0 600 00000000 0 0 0\neth0 00000000 0100000A 0003 0 0 100 00000000 0 0 0";
  assert.deepEqual(defaultRouteInterfaces(routes), ["eth0"]);
  const interfaces = {
    wlan0: [address("192.168.1.50")],
    eth0: [address("10.0.0.20")],
  };
  assert.equal(
    discoverNetwork({
      interfaces,
      defaultInterfaces: defaultRouteInterfaces(routes),
    }).auto,
    "http://10.0.0.20:3000",
  );
  assert.equal(
    discoverNetwork({ interfaces, defaultInterfaces: ["wlan0", "eth0"] }).auto,
    null,
  );
  assert.match(discoverNetwork({ interfaces }).warning, /incertaine/);
});
