package cz.hugo.centrum;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(ServerPlugin.class);
        super.onCreate(null);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (!ServerAddress.read(this).isEmpty()) openCentrum();
    }

    void openCentrum() {
        startActivity(new Intent(this, CentrumActivity.class));
        finish();
    }
}
