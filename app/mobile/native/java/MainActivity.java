package cz.hugo.centrum;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(ServerPlugin.class);
        super.onCreate(state);
        if (!ServerAddress.read(this).isEmpty()) openCentrum();
    }

    void openCentrum() {
        startActivity(new Intent(this, CentrumActivity.class));
        finish();
    }
}
