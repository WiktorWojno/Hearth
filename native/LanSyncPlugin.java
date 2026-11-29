package com.hearth.chat;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name="LanSync")
public class LanSyncPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    @PluginMethod public void request(PluginCall call) {
        io.execute(() -> {
            try {
                JSONObject result = LanSyncJob.request(call.getData());
                call.resolve(new JSObject(result.toString()));
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }
    @PluginMethod public void queue(PluginCall call) {
        io.execute(() -> {
            try { LanSyncJob.stage(getContext(), call.getData()); call.resolve(); }
            catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }
    @PluginMethod public void receipt(PluginCall call) {
        String channel=call.getString("channel","");
        String data=getContext().getSharedPreferences("sync-receipts",Context.MODE_PRIVATE).getString(channel,"{}");
        try { call.resolve(new JSObject(data)); } catch(Exception e){call.reject("Invalid sync receipt",e);}
    }
    @PluginMethod public void discard(PluginCall call) {
        io.execute(() -> {
            try { LanSyncJob.discard(getContext(),call.getString("channel",""));call.resolve(); }
            catch(Exception e){call.reject(e.getMessage(),e);}
        });
    }
    @Override protected void handleOnDestroy(){io.shutdown();super.handleOnDestroy();}
}
