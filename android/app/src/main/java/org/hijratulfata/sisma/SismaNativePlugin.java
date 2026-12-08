package org.hijratulfata.sisma;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SismaNative")
public class SismaNativePlugin extends Plugin {
    @PluginMethod
    public void getCapabilities(PluginCall call) {
        int resId = getContext()
            .getResources()
            .getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("hasFirebase", resId != 0);
        call.resolve(ret);
    }
}
