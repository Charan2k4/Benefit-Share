package in.benefitshare.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The pages use the whole screen on every Android version and leave room for the system bars themselves.
        EdgeToEdge.enable(this);
    }
}
