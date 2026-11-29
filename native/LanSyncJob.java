package com.hearth.chat;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.AtomicFile;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.*;
import org.json.JSONObject;

/** Sends the last saved phone edits when an unmetered network becomes available. */
public class LanSyncJob extends JobService {
    private static final int JOB = 9187;
    private static final Object files = new Object();
    private volatile boolean stopped;
    private static File dir(Context ctx){return ctx.getDir("sync-outbox",Context.MODE_PRIVATE);}
    private static AtomicFile file(Context ctx,String channel) throws IOException {
        if(!channel.matches("[a-f0-9]{32}"))throw new IOException("Invalid pairing");
        return new AtomicFile(new File(dir(ctx),channel+".json"));
    }
    private static byte[] bytes(InputStream in, int limit) throws IOException {
        try(InputStream stream=in; ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[16384];int n;
            while((n=stream.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("Account is too large");out.write(buffer,0,n);}
            return out.toByteArray();
        }
    }
    private static String hash(byte[] b) throws GeneralSecurityException{
        StringBuilder out=new StringBuilder();for(byte x:MessageDigest.getInstance("SHA-256").digest(b))out.append(String.format(java.util.Locale.ROOT,"%02x",x));return out.toString();
    }
    static JSONObject request(JSONObject q) throws Exception{
        URI endpoint=new URI(q.getString("endpoint"));String host=endpoint.getHost(),pin=q.getString("pin"),action=q.getString("action");
        if(!"https".equals(endpoint.getScheme())||host==null||!host.matches("[0-9]+(\\.[0-9]+){3}")||
           !InetAddress.getByName(host).isSiteLocalAddress()||endpoint.getUserInfo()!=null||
           !endpoint.getPath().isEmpty()||endpoint.getQuery()!=null||endpoint.getFragment()!=null||
           !pin.matches("[a-f0-9]{64}")||!action.matches("join|status|read|write|leave"))throw new IOException("Invalid local pairing address");
        X509TrustManager trust=new X509TrustManager(){
            public void checkClientTrusted(X509Certificate[] chain,String type)throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] chain,String type)throws CertificateException{
                try{if(chain.length==0||!pin.equals(hash(chain[0].getEncoded())))throw new CertificateException("PC identity changed");chain[0].checkValidity();}
                catch(GeneralSecurityException e){throw new CertificateException("PC identity could not be verified",e);}
            }
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
        };
        SSLContext tls=SSLContext.getInstance("TLS");tls.init(null,new TrustManager[]{trust},null);
        HttpsURLConnection c=(HttpsURLConnection)new URL(endpoint+"/sync/"+action).openConnection(Proxy.NO_PROXY);
        try{
            c.setSSLSocketFactory(tls.getSocketFactory());c.setHostnameVerifier((name,session)->host.equals(name));
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(4000);c.setReadTimeout(90000);c.setRequestMethod("POST");c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json");c.setRequestProperty("Authorization","Bearer "+q.optString("token"));
            byte[] data=q.getJSONObject("body").toString().getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(data.length);
            try(OutputStream out=c.getOutputStream()){out.write(data);}
            int status=c.getResponseCode();
            if(status!=200)throw new IOException("Sync "+status+": "+new String(bytes(c.getErrorStream(),2048),StandardCharsets.UTF_8).trim());
            return new JSONObject(new String(bytes(c.getInputStream(),136*1024*1024),StandardCharsets.UTF_8));
        }finally{c.disconnect();}
    }
    private static void schedule(Context ctx) throws IOException{
        JobScheduler scheduler=(JobScheduler)ctx.getSystemService(JOB_SCHEDULER_SERVICE);
        for(JobInfo pending:scheduler.getAllPendingJobs())if(pending.getId()==JOB)return;
        JobInfo job=new JobInfo.Builder(JOB,new ComponentName(ctx,LanSyncJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setPersisted(true)
            .setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
        if(scheduler.schedule(job)!=JobScheduler.RESULT_SUCCESS)throw new IOException("Android could not schedule background sync");
    }
    static void stage(Context ctx,JSONObject data)throws Exception{
        synchronized(files){
            String channel=data.getJSONObject("body").getString("channel");AtomicFile target=file(ctx,channel);
            data.put("queueId",java.util.UUID.randomUUID().toString());FileOutputStream out=target.startWrite();
            try{out.write(data.toString().getBytes(StandardCharsets.UTF_8));target.finishWrite(out);}
            catch(Exception e){target.failWrite(out);throw e;}
            schedule(ctx);
        }
    }
    static void discard(Context ctx,String channel)throws Exception{
        synchronized(files){file(ctx,channel).delete();ctx.getSharedPreferences("sync-receipts",MODE_PRIVATE).edit().remove(channel).commit();}
    }
    private boolean upload(File source)throws Exception{
        String channel=source.getName().replace(".json","");AtomicFile target=file(this,channel);JSONObject item;
        synchronized(files){item=new JSONObject(new String(target.readFully(),StandardCharsets.UTF_8));}
        JSONObject answer=null;
        try{
            JSONObject receipt=new JSONObject(getSharedPreferences("sync-receipts",MODE_PRIVATE).getString(channel,"{}"));
            JSONObject body=item.getJSONObject("body");
            if(receipt.optInt("rev")>body.getInt("base"))body.put("base",receipt.getInt("rev"));
            answer=request(item);
        }
        catch(IOException e){
            String reason=String.valueOf(e.getMessage());if(!reason.startsWith("Sync 409:")&&!reason.startsWith("Sync 403:"))throw e;
        }
        synchronized(files){
            if(!target.getBaseFile().exists())return true;
            if(answer!=null)getSharedPreferences("sync-receipts",MODE_PRIVATE).edit().putString(channel,answer.toString()).commit();
            JSONObject current=new JSONObject(new String(target.readFully(),StandardCharsets.UTF_8));
            if(!item.getString("queueId").equals(current.getString("queueId")))return false;
            target.delete();return true;
        }
    }
    @Override public boolean onStartJob(JobParameters params){
        stopped=false;new Thread(()->{
            boolean retry=false;File[] pending=dir(this).listFiles((d,name)->name.endsWith(".json"));
            if(pending!=null)for(File source:pending){if(stopped)return;try{if(!upload(source))retry=true;}catch(Exception e){retry=true;}}
            synchronized(files){File[] remaining=dir(this).listFiles((d,name)->name.endsWith(".json"));if(!stopped)jobFinished(params,retry||(remaining!=null&&remaining.length>0));}
        },"hearth-sync").start();return true;
    }
    @Override public boolean onStopJob(JobParameters params){stopped=true;return true;}
}
