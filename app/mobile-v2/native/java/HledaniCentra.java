package cz.hugo.centrum;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONObject;

/**
 * Najde HUGO Centrum v síti oddělení stejně, jako ho hledají medvídci: UDP broadcast „HUGO_DISCOVER“ na port 47800.
 * Centrum odpoví adresou brány pro medvídky (ws://IP:3001/…); z ní vezmeme IP a ověříme rozhraní na portu 5173.
 * Centrum si jen zapíše řádek do konzole, nic dalšího se nestane (telefon se nepáruje jako medvídek).
 */
final class HledaniCentra {
    static final int UDP_PORT = 47800;
    static final int WEB_PORT = 5173;
    /** místně spravovaná MAC (02:…): nikdy nekoliduje se skutečným medvídkem */
    private static final String DOTAZ = "HUGO_DISCOVER 02:48:55:47:4D:41 android";

    private HledaniCentra() {}

    /** Výsledek hledání: centra připravená pro telefon a centra, která odpověděla, ale mobilní přístup nemají zapnutý. */
    static final class Vysledek {
        final List<String> pripravena = new ArrayList<>();
        /** IP adresy centra, které odpovědělo medvídkům, ale na portu 5173 telefon nepustí (HUGO_MOBIL, firewall) */
        final List<String> bezMobilu = new ArrayList<>();
    }

    /** Adresy centra, které odpověděly a mají rozhraní pro telefon (např. http://192.168.1.50:5173). */
    static Vysledek najit(int cekatMs) {
        Vysledek v = new Vysledek();
        if (!ServerAddress.localTest()) return v;
        Set<String> hostitele = new LinkedHashSet<>();
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            s.setSoTimeout(300);
            byte[] zprava = DOTAZ.getBytes(StandardCharsets.UTF_8);
            for (InetAddress cil : adresyBroadcastu()) {
                try {
                    s.send(new DatagramPacket(zprava, zprava.length, cil, UDP_PORT));
                } catch (Exception jinaSit) {
                    // rozhraní bez cesty (mobilní data, VPN): přeskočit
                }
            }
            long konec = System.currentTimeMillis() + cekatMs;
            byte[] buf = new byte[512];
            while (System.currentTimeMillis() < konec) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try {
                    s.receive(p);
                } catch (SocketTimeoutException nic) {
                    continue;
                }
                String host = hostZOdpovedi(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                if (host != null && host.equals(p.getAddress().getHostAddress())) hostitele.add(host);
                if (hostitele.size() == 8) break;
            }
        } catch (Exception e) {
            return v;
        }
        for (String host : hostitele) {
            String origin = "http://" + host + ":" + WEB_PORT;
            try {
                String o = ServerAddress.parse(origin);
                if (odpovida(o)) v.pripravena.add(o);
                else v.bezMobilu.add(host);
            } catch (IllegalArgumentException verejnaAdresa) {
                // HTTP jen na místní síť; veřejnou adresu musí správce zadat jako HTTPS
                v.bezMobilu.add(host);
            }
        }
        return v;
    }

    private static String hostZOdpovedi(String text) {
        try {
            JSONObject o = new JSONObject(text);
            if (!"hugo_server".equals(o.optString("typ"))) return null;
            URI uri = URI.create(o.getString("url"));
            return uri.getHost();
        } catch (Exception e) {
            return null;
        }
    }

    private static List<InetAddress> adresyBroadcastu() throws Exception {
        List<InetAddress> l = new ArrayList<>();
        l.add(InetAddress.getByName("255.255.255.255"));
        for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!ni.isUp() || ni.isLoopback()) continue;
            for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                if (ia.getBroadcast() != null && !l.contains(ia.getBroadcast())) l.add(ia.getBroadcast());
            }
        }
        return l;
    }

    /** Stejná kontrola jako při ručním zadání: /api/ucet/stav musí vrátit stav účtu HUGO. */
    static boolean odpovida(String origin) {
        HttpURLConnection connection = null;
        try {
            connection = ServerAddress.request(origin, ServerAddress.ACCOUNT, 4000);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != 200) return false;
            String type = connection.getContentType();
            if (type == null || !type.startsWith("application/json")) return false;
            try (InputStream stream = connection.getInputStream(); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024];
                int size;
                while ((size = stream.read(buffer)) != -1) {
                    if (data.size() + size > 16_384) return false;
                    data.write(buffer, 0, size);
                }
                JSONObject state = new JSONObject(new String(data.toByteArray(), StandardCharsets.UTF_8));
                return state.opt("prvniSpusteni") instanceof Boolean && state.opt("zamceno") instanceof Boolean && state.has("uzivatel");
            }
        } catch (Exception e) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
