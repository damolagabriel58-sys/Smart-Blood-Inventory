"""V3 synthetic-prototype SARIMAX inference. Load only trusted local artifacts."""
import json, hashlib
from pathlib import Path
import numpy as np
import pandas as pd
import statsmodels
import joblib, sklearn, scipy
from statsmodels.tsa.statespace.sarimax import SARIMAXResults

KEYS = ['Blood_Group','Blood_Component']
PLAN_COLS = ['Scheduled_Surgeries','Scheduled_Transfusion_Visits','Expected_Maternity_Cases']
TARGET = 'Units_Requested'

def _day(x):
    d = pd.Timestamp(x)
    if pd.isna(d) or d.tz is not None or d != d.normalize():
        raise ValueError('Dates must be timezone-naive calendar dates.')
    return d

def _plans(frame, dates, origin):
    p = frame.copy()
    for col in ['Date','Plan_Known_From']:
        p[col] = p[col].map(_day)
    if p.Date.duplicated().any():
        raise ValueError('Duplicate activity plan dates.')
    p = p.set_index('Date').reindex(dates)
    x = p[PLAN_COLS].apply(pd.to_numeric, errors='raise').astype(float)
    if p.Plan_Known_From.isna().any() or not np.isfinite(x.to_numpy()).all() or (x < 0).any().any() or (x % 1 != 0).any().any():
        raise ValueError('Missing or invalid daily activity plans.')
    if (p.Plan_Known_From > origin).any() or (p.Plan_Known_From > p.index).any():
        raise ValueError('Activity plan unavailable at forecast origin or target date.')
    return x

class _SARIMAXForecaster:
    """Immutable loaded bundle. Each forecast can extend state from the original cutoff."""
    def __init__(self, bundle_dir):
        self.bundle = Path(bundle_dir).resolve()
        self.manifest = json.loads((self.bundle/'manifest.json').read_text(encoding='utf-8'))
        m = self.manifest
        if m['dataset'] != 'V3' or m['method'] != 'SARIMAX' or m['horizon'] != 7:
            raise ValueError('Unexpected model manifest.')
        import sys
        if m['versions']['statsmodels'] != statsmodels.__version__ or m['versions']['numpy'] != np.__version__ or m['versions']['pandas'] != pd.__version__ or m['versions']['python_major_minor'] != f'{sys.version_info.major}.{sys.version_info.minor}':
            raise RuntimeError('Use the Python and package versions recorded in manifest.json.')
        self.cutoff = _day(m['history_end'])
        self.mean = pd.Series(m['scaling']['mean'], dtype=float).loc[PLAN_COLS]
        self.std = pd.Series(m['scaling']['std'], dtype=float).loc[PLAN_COLS]
        if not np.isfinite(self.mean).all() or not np.isfinite(self.std).all() or (self.std <= 0).any():
            raise ValueError('Invalid scaling.')
        self.models = {}
        for row in m['models']:
            key = (row['blood_group'],row['blood_component'])
            path = (self.bundle/row['file']).resolve()
            if not path.is_relative_to(self.bundle): raise ValueError('Invalid artifact path.')
            if hashlib.sha256(path.read_bytes()).hexdigest() != row['sha256']: raise ValueError(f'Checksum mismatch: {path.name}')
            if key in self.models: raise ValueError('Duplicate model key.')
            # Pickle loading can execute code. Never load untrusted files.
            state = joblib.load(path)
            if pd.Timestamp(state.model.data.dates[-1]) != self.cutoff: raise ValueError('Model cutoff mismatch.')
            self.models[key] = state
        if len(self.models) != 32: raise ValueError('Expected exactly 32 category models.')

    def forecast(self, plans, origin=None, new_demand=None):
        """Return 224 daily predictions. For later origins supply complete actual demand
        for cutoff+1 through origin and corresponding activity plans, plus seven future plans.
        Never supply future actual demand. new_demand uses D1's four forecasting columns.
        """
        origin = self.cutoff if origin is None else _day(origin)
        if origin < self.cutoff: raise ValueError('Origin predates exported model cutoff.')
        future = pd.date_range(origin+pd.Timedelta(days=1),periods=7,freq='D')
        future_x = (_plans(plans,future,origin)-self.mean)/self.std
        past_x = None; wide = None
        if origin > self.cutoff:
            if new_demand is None: raise ValueError('New observed demand is required for a later origin.')
            actual = new_demand.copy(); actual['Date'] = actual.Date.map(_day)
            dates = pd.date_range(self.cutoff+pd.Timedelta(days=1),origin,freq='D')
            if set(actual.Date) != set(dates) or actual.duplicated(['Date',*KEYS]).any(): raise ValueError('Supply exactly the missing observed days; no duplicate or future demand.')
            wide = actual.pivot(index='Date',columns=KEYS,values=TARGET).sort_index().asfreq('D')
            if set(wide.columns)!=set(self.models) or not wide.index.equals(dates): raise ValueError('Missing or unexpected blood category.')
            wide = wide.apply(pd.to_numeric, errors='raise').astype(float)
            a=wide.to_numpy()
            if not np.isfinite(a).all() or (a<0).any() or (a%1!=0).any(): raise ValueError('Invalid actual demand.')
            past_x = (_plans(plans,dates,origin)-self.mean)/self.std
        elif new_demand is not None and len(new_demand):
            raise ValueError('No new demand expected at the saved cutoff.')
        records=[]
        for (g,c),saved in self.models.items():
            state = saved if wide is None else saved.extend(wide[(g,c)], exog=past_x, validate_specification=False)
            pred = np.asarray(state.get_forecast(steps=7,exog=future_x).predicted_mean,dtype=float)
            if pred.shape != (7,) or not np.isfinite(pred).all(): raise RuntimeError(f'Invalid forecast for {g}/{c}')
            for h,(date,value) in enumerate(zip(future,np.maximum(pred,0)),1):
                records.append({'Forecast_Origin':origin,'Date':date,'Horizon':h,'Blood_Group':g,'Blood_Component':c,'Predicted_Demand':float(value),'Method':'SARIMAX'})
        return pd.DataFrame(records).sort_values(['Date',*KEYS]).reset_index(drop=True)

METHODS=('SARIMAX','Random_Forest','Gradient_Boosting')
LAGS=[1,7,14,30]
FEATURES=KEYS+['Day_of_Week','Month','Day_of_Month','Is_Weekend']+[f'Demand_Lag_{n}' for n in LAGS]+['Rolling_Mean_7','Rolling_Mean_30','Rolling_Std_7']+PLAN_COLS

def make_features(history,date,plan):
    h=history.tail(30).to_numpy(dtype=float)
    if len(h)!=30 or history.index[-1]!=date-pd.Timedelta(days=1): raise ValueError('Need 30 consecutive prior days')
    d={'Blood_Group':history.columns.get_level_values(0),'Blood_Component':history.columns.get_level_values(1),'Day_of_Week':date.dayofweek,'Month':date.month,'Day_of_Month':date.day,'Is_Weekend':int(date.dayofweek>=5)}
    for lag in LAGS: d[f'Demand_Lag_{lag}']=h[-lag]
    d.update(Rolling_Mean_7=h[-7:].mean(axis=0),Rolling_Mean_30=h.mean(axis=0),Rolling_Std_7=h[-7:].std(axis=0,ddof=1)); d.update(plan.to_dict())
    return pd.DataFrame(d)[FEATURES]

def recursive(pipe,history,plans):
    h=history.tail(30).astype(float).copy(); rows=[]
    for date,plan in plans.iterrows():
        p=np.maximum(0,np.asarray(pipe.predict(make_features(h,date,plan)),dtype=float))
        if p.shape!=(32,) or not np.isfinite(p).all(): raise RuntimeError('Invalid forecast')
        rows.append(p); h.loc[date]=p; h=h.tail(30)
    return np.vstack(rows)

class BloodDemandForecaster(_SARIMAXForecaster):
    def __init__(self,bundle_dir):
        super().__init__(bundle_dir)
        m=self.manifest
        for k,v in [('sklearn',sklearn.__version__),('joblib',joblib.__version__),('scipy',scipy.__version__)]:
            if m['versions'][k]!=v: raise RuntimeError('Package version mismatch: '+k)
        self.trees={}
        for method,entry in m['trees'].items():
            p=(self.bundle/entry['file']).resolve()
            if not p.is_relative_to(self.bundle) or hashlib.sha256(p.read_bytes()).hexdigest()!=entry['sha256']: raise ValueError('Invalid artifact')
            self.trees[method]=joblib.load(p)
        if set(self.trees)!=set(METHODS[1:]): raise ValueError('Missing tree models')
        p=self.bundle/'history_tail.csv'
        if hashlib.sha256(p.read_bytes()).hexdigest()!=m['history_tail_sha256']: raise ValueError('History checksum mismatch')
        self.history=pd.read_csv(p,parse_dates=['Date']).pivot(index='Date',columns=KEYS,values=TARGET).sort_index().asfreq('D').astype(float)
        if self.history.shape!=(30,32) or set(self.history.columns)!=set(self.models) or not self.history.index.equals(pd.date_range(self.cutoff-pd.Timedelta(days=29),self.cutoff)) or not np.isfinite(self.history.to_numpy()).all(): raise ValueError('Invalid history')
    def forecast(self,plans,origin=None,new_demand=None,method='SARIMAX'):
        if method not in METHODS: raise ValueError(f'Choose {METHODS}')
        if method=='SARIMAX': return super().forecast(plans,origin,new_demand)
        origin=self.cutoff if origin is None else _day(origin)
        if origin<self.cutoff: raise ValueError('Origin predates cutoff')
        future=pd.date_range(origin+pd.Timedelta(days=1),periods=7,freq='D')
        x=_plans(plans,future,origin); history=self.history.copy()
        if origin>self.cutoff:
            if new_demand is None: raise ValueError('New observed demand required')
            a=new_demand.copy(); a['Date']=a.Date.map(_day)
            dates=pd.date_range(self.cutoff+pd.Timedelta(days=1),origin,freq='D')
            if set(a.Date)!=set(dates) or a.duplicated(['Date',*KEYS]).any(): raise ValueError('Missing, duplicate or future actual demand')
            w=a.pivot(index='Date',columns=KEYS,values=TARGET).sort_index().asfreq('D')
            if set(w.columns)!=set(history.columns) or not w.index.equals(dates): raise ValueError('Invalid categories or dates')
            w=w.reindex(columns=history.columns).apply(pd.to_numeric,errors='raise').astype(float); arr=w.to_numpy()
            if not np.isfinite(arr).all() or (arr<0).any() or (arr%1!=0).any(): raise ValueError('Invalid observed demand')
            history=pd.concat([history,w])
        elif new_demand is not None and len(new_demand): raise ValueError('No new demand expected at cutoff')
        pred=recursive(self.trees[method],history,x)
        return pd.DataFrame({'Forecast_Origin':origin,'Date':np.repeat(future.to_numpy(),32),'Horizon':np.repeat(np.arange(1,8),32),'Blood_Group':np.tile(history.columns.get_level_values(0),7),'Blood_Component':np.tile(history.columns.get_level_values(1),7),'Predicted_Demand':pred.ravel(),'Method':method})
    def forecast_all(self,plans,origin=None,new_demand=None):
        return pd.concat([self.forecast(plans,origin,new_demand,method=m) for m in METHODS],ignore_index=True)
